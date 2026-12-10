// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Base} from "./Base.t.sol";
import {OncePurchases} from "../src/OncePurchases.sol";
import {OnceMilestones} from "../src/OnceMilestones.sol";
import {MockFiatToken} from "./mocks/MockFiatToken.sol";

contract RecipeAuth is Base {
    uint256 internal lenderBKey = 0xB2B2;
    uint256 internal lenderCKey = 0xC3C3;

    function _mintFunders() internal {
        MockFiatToken(address(token)).mint(vm.addr(lenderBKey), 1_000_000);
        MockFiatToken(address(token)).mint(vm.addr(lenderCKey), 1_000_000);
    }

    function _sig3009(uint256 key, address to, uint256 amt, bytes32 nonce, uint256 vb) internal view returns (uint8 v, bytes32 r, bytes32 s) {
        bytes32 h = keccak256(abi.encode(RWA_TYPEHASH, vm.addr(key), to, amt, 0, vb, nonce));
        (v, r, s) = vm.sign(key, keccak256(abi.encodePacked("\x19\x01", token.DOMAIN_SEPARATOR(), h)));
    }
}

contract OncePurchasesTest is RecipeAuth {
    OncePurchases pur;
    address confirmer = makeAddr("confirmer");

    function setUp() public override {
        super.setUp();
        _mintFunders();
        pur = new OncePurchases(address(token), address(identity), feeReserve, FEE_BPS);
    }

    function _open(uint256 target) internal returns (bytes32 id) {
        vm.prank(confirmer);
        id = pur.open(EXP_ID, target, uint64(block.timestamp + 1 hours), uint64(block.timestamp + 2 hours), 10);
    }

    function _fund(bytes32 id, uint256 key, uint256 amt) internal {
        bytes32 att = keccak256(abi.encode(key, amt));
        uint256 vb = block.timestamp + 1 hours;
        (uint8 v, bytes32 r, bytes32 s) = _sig3009(key, address(pur), amt, pur.authorizationNonce(id, vm.addr(key), amt, att), vb);
        vm.prank(makeAddr("relayer"));
        pur.contribute(id, vm.addr(key), amt, att, OncePurchases.Auth(0, vb, v, r, s));
    }

    function test_threeFundersThenConfirmPaysSeller() public {
        bytes32 id = _open(300_000);
        _fund(id, importerKey, 150_000);
        _fund(id, lenderAKey, 100_000);
        _fund(id, lenderBKey, 50_000);
        assertEq(uint8(pur.purchaseOf(id).state), uint8(OncePurchases.State.Funded));
        uint256 e0 = token.balanceOf(exporter);
        vm.prank(confirmer);
        pur.confirm(id);
        assertEq(token.balanceOf(exporter) - e0, 297_000);
        assertEq(token.balanceOf(feeReserve), 3_000);
        assertEq(token.balanceOf(address(pur)), 0);
    }

    function test_missedTarget_refundsProRata() public {
        bytes32 id = _open(300_000);
        uint256 a0 = token.balanceOf(lenderA);
        _fund(id, lenderAKey, 100_000);
        vm.expectRevert(OncePurchases.NotRefundable.selector);
        pur.refund(id);
        vm.warp(block.timestamp + 1 hours + 1);
        pur.refund(id);
        assertEq(token.balanceOf(lenderA), a0);
    }

    function test_failedVerification_refunds_and_lateDelivery_refunds() public {
        bytes32 id = _open(100_000);
        _fund(id, lenderAKey, 100_000);
        vm.expectRevert(OncePurchases.NotConfirmer.selector);
        pur.failVerification(id);
        vm.prank(confirmer);
        pur.failVerification(id);
        assertEq(token.balanceOf(address(pur)), 0);
        bytes32 id2 = _open(100_000);
        _fund(id2, lenderBKey, 100_000);
        vm.warp(block.timestamp + 2 hours + 1);
        vm.prank(confirmer);
        vm.expectRevert(OncePurchases.BadState.selector);
        pur.confirm(id2);
        pur.refund(id2);
        assertEq(token.balanceOf(address(pur)), 0);
    }

    function test_overTarget_expired_frozen_and_bounds() public {
        bytes32 id = _open(100_000);
        bytes32 att = keccak256("x");
        uint256 vb = block.timestamp + 1 hours;
        (uint8 v, bytes32 r, bytes32 s) = _sig3009(lenderAKey, address(pur), 200_000, pur.authorizationNonce(id, lenderA, 200_000, att), vb);
        vm.expectRevert(OncePurchases.OverTarget.selector);
        pur.contribute(id, lenderA, 200_000, att, OncePurchases.Auth(0, vb, v, r, s));
        vm.expectRevert(OncePurchases.BadParams.selector);
        pur.open(EXP_ID, 1, uint64(block.timestamp + 1), uint64(block.timestamp + 1), 11);
        _fund(id, lenderAKey, 100_000);
        uint64 dl = uint64(block.timestamp + 1 hours);
        address n = makeAddr("newPayout");
        identity.requestReroute(EXP_ID, n, dl, recoveryPk, _rerouteSig(n, dl));
        vm.prank(confirmer);
        vm.expectRevert(OncePurchases.IdentityFrozen.selector);
        pur.confirm(id);
    }

    function test_maxFunders() public {
        vm.prank(confirmer);
        bytes32 id = pur.open(EXP_ID, 300_000, uint64(block.timestamp + 1 hours), uint64(block.timestamp + 2 hours), 2);
        _fund(id, lenderAKey, 100_000);
        _fund(id, lenderBKey, 100_000);
        bytes32 att = keccak256("c");
        uint256 vb = block.timestamp + 1 hours;
        (uint8 v, bytes32 r, bytes32 s) = _sig3009(lenderCKey, address(pur), 100_000, pur.authorizationNonce(id, vm.addr(lenderCKey), 100_000, att), vb);
        vm.expectRevert(OncePurchases.TooManyFunders.selector);
        pur.contribute(id, vm.addr(lenderCKey), 100_000, att, OncePurchases.Auth(0, vb, v, r, s));
    }
}

contract OnceMilestonesTest is RecipeAuth {
    OnceMilestones ms;
    bytes32 constant MID = keccak256("MILESTONES-1");

    function setUp() public override {
        super.setUp();
        _mintFunders();
        ms = new OnceMilestones(address(token), address(identity), address(pqv), feeReserve, FEE_BPS);
    }

    function _open() internal returns (uint256[] memory amts, bytes32[] memory vks) {
        amts = new uint256[](3);
        vks = new bytes32[](3);
        amts[0] = 100_000; amts[1] = 200_000; amts[2] = 300_000;
        for (uint256 i = 0; i < 3; i++) vks[i] = keccak256(verifierPk);
        uint64 fd = uint64(block.timestamp + 1 days);
        uint256 vb = block.timestamp + 1 hours;
        (uint8 v, bytes32 r, bytes32 s) = _sig3009(importerKey, address(ms), 600_000, ms.authorizationNonce(MID, importer, EXP_ID, amts, vks, fd), vb);
        vm.prank(makeAddr("relayer"));
        ms.open(MID, importer, EXP_ID, amts, vks, fd, OnceMilestones.Auth(0, vb, v, r, s));
    }

    function _release(uint256 i) internal {
        uint64 dl = uint64(block.timestamp + 1 hours);
        ms.release(MID, i, dl, verifierPk, _pqSign(verifierPk, ms.milestoneDigest(MID, i, dl)));
    }

    function test_releaseTwo_thenRefundRemaining() public {
        _open();
        uint256 e0 = token.balanceOf(exporter);
        _release(0);
        _release(1);
        assertEq(token.balanceOf(exporter) - e0, 297_000); // 300,000 − 1% fee
        assertEq(token.balanceOf(feeReserve), 3_000);
        vm.expectRevert(OnceMilestones.TooEarly.selector);
        ms.refundRemaining(MID);
        uint256 i0 = token.balanceOf(importer);
        vm.warp(block.timestamp + 1 days + 1);
        ms.refundRemaining(MID);
        assertEq(token.balanceOf(importer) - i0, 300_000);
        assertEq(token.balanceOf(address(ms)), 0);
    }

    function test_badSignature_wrongKey_double_expired() public {
        _open();
        uint64 dl = uint64(block.timestamp + 1 hours);
        bytes memory forged = _pqSign(verifierPk, ms.milestoneDigest(MID, 1, dl)); // signed for another index
        vm.expectRevert(OnceMilestones.BadPqSignature.selector);
        ms.release(MID, 0, dl, verifierPk, forged);
        vm.expectRevert(OnceMilestones.PqKeyMismatch.selector);
        ms.release(MID, 0, dl, recoveryPk, forged);
        bytes memory s0 = _pqSign(verifierPk, ms.milestoneDigest(MID, 0, dl));
        ms.release(MID, 0, dl, verifierPk, s0);
        vm.expectRevert(OnceMilestones.AlreadyReleased.selector);
        ms.release(MID, 0, dl, verifierPk, s0);
        bytes memory s1 = _pqSign(verifierPk, ms.milestoneDigest(MID, 1, dl));
        vm.warp(block.timestamp + 2 hours);
        vm.expectRevert(OnceMilestones.SignatureExpired.selector);
        ms.release(MID, 1, dl, verifierPk, s1);
    }

    function test_allReleased_closes() public {
        _open();
        _release(0); _release(1); _release(2);
        assertTrue(ms.obligationOf(MID).closed);
        vm.warp(block.timestamp + 2 days);
        vm.expectRevert(OnceMilestones.Closed.selector);
        ms.refundRemaining(MID);
    }

    function test_frozenPayee_and_duplicateId() public {
        (uint256[] memory amts, bytes32[] memory vks) = _open();
        uint64 dl = uint64(block.timestamp + 1 hours);
        address n = makeAddr("newPayout");
        identity.requestReroute(EXP_ID, n, dl, recoveryPk, _rerouteSig(n, dl));
        bytes memory sig = _pqSign(verifierPk, ms.milestoneDigest(MID, 0, dl));
        vm.expectRevert(OnceMilestones.IdentityFrozen.selector);
        ms.release(MID, 0, dl, verifierPk, sig);
        uint64 fd = uint64(block.timestamp + 1 days);
        OnceMilestones.Auth memory a = OnceMilestones.Auth(0, 0, 27, bytes32(0), bytes32(0));
        vm.expectRevert(OnceMilestones.Exists.selector);
        ms.open(MID, importer, EXP_ID, amts, vks, fd, a);
    }
}
