// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Base} from "./Base.t.sol";
import {OnceMetered} from "../src/OnceMetered.sol";
import {MockFiatToken} from "./mocks/MockFiatToken.sol";

contract OnceMeteredTicksTest is Base {
    OnceMetered m;
    bytes32 constant TID = keccak256("TICKS-1");
    uint256 constant TICK = 10_000; // 0.010000 tUSD8
    uint8 constant N = 5;
    uint64 constant PER = 600;

    function setUp() public override {
        super.setUp();
        m = new OnceMetered(address(token), address(identity), address(pqv), feeReserve, FEE_BPS);
    }

    function _auth(bytes32 id, uint256 a, uint8 n) internal view returns (OnceMetered.Auth memory au) {
        au.validBefore = block.timestamp + 1 hours;
        bytes32 nonce = m.tickAuthorizationNonce(id, importer, EXP_ID, a, n, PER, keccak256(verifierPk));
        bytes32 sh = keccak256(abi.encode(RWA_TYPEHASH, importer, address(m), a * n, 0, au.validBefore, nonce));
        (au.v, au.r, au.s) = vm.sign(importerKey, keccak256(abi.encodePacked("\x19\x01", token.DOMAIN_SEPARATOR(), sh)));
    }

    function _open(bytes32 id) internal {
        OnceMetered.Auth memory au = _auth(id, TICK, N);
        vm.prank(makeAddr("relayer"));
        m.openTicks(id, importer, EXP_ID, TICK, N, PER, keccak256(verifierPk), au);
    }

    function _release(uint8 i) internal {
        uint64 dl = uint64(block.timestamp + 300);
        bytes memory sig = _pqSign(verifierPk, m.tickDigest(TID, i, dl));
        m.releaseTick(TID, i, dl, verifierPk, sig);
    }

    uint256 e0;
    uint256 f0;
    uint256 i0;

    function _haltAt(uint8 i) internal {
        uint64 dl = uint64(block.timestamp + 300);
        m.halt(TID, i, dl, verifierPk, _pqSign(verifierPk, m.tickFailDigest(TID, i, dl)));
    }

    function _tryReleaseHalted(uint8 i) internal {
        uint64 dl = uint64(block.timestamp + 300);
        bytes memory s2 = _pqSign(verifierPk, m.tickDigest(TID, i, dl));
        vm.expectRevert(OnceMetered.SessionHalted.selector);
        m.releaseTick(TID, i, dl, verifierPk, s2);
    }

    function test_demo_twoPassThirdFails() public {
        e0 = token.balanceOf(exporter);
        f0 = token.balanceOf(feeReserve);
        i0 = token.balanceOf(importer);
        _open(TID);
        _release(0);
        _release(1);
        _haltAt(2);
        _tryReleaseHalted(2);
        m.refundRemaining(TID);
        assertEq(token.balanceOf(exporter) - e0, 19_800);
        assertEq(token.balanceOf(feeReserve) - f0, 200);
        assertEq(i0 - token.balanceOf(importer), 20_000); // paid 50,000, refunded 30,000
        assertEq(token.balanceOf(address(m)), 0);
    }

    function test_outOfOrder_wrongKey_replay_double() public {
        _open(TID);
        uint64 dl = uint64(block.timestamp + 300);
        bytes memory s1 = _pqSign(verifierPk, m.tickDigest(TID, 1, dl));
        vm.expectRevert(OnceMetered.BadTick.selector);
        m.releaseTick(TID, 1, dl, verifierPk, s1);
        bytes memory s0wrongMsg = s1; // signature for tick 1 presented as tick 0
        vm.expectRevert(OnceMetered.BadPqSignature.selector);
        m.releaseTick(TID, 0, dl, verifierPk, s0wrongMsg);
        bytes memory s0 = _pqSign(recoveryPk, m.tickDigest(TID, 0, dl));
        vm.expectRevert(OnceMetered.BadPqKey.selector);
        m.releaseTick(TID, 0, dl, recoveryPk, s0);
        bytes memory good = _pqSign(verifierPk, m.tickDigest(TID, 0, dl));
        m.releaseTick(TID, 0, dl, verifierPk, good);
        vm.expectRevert(OnceMetered.BadTick.selector); // replay / double release
        m.releaseTick(TID, 0, dl, verifierPk, good);
    }

    function test_refundBeforeDeadline_reverts_thenAfterDeadline_ok() public {
        _open(TID);
        _release(0);
        vm.expectRevert(OnceMetered.NotRefundable.selector);
        m.refundRemaining(TID);
        vm.warp(block.timestamp + 2 * PER + 1); // tick 1 missed its deadline
        uint64 dl = uint64(block.timestamp + 300);
        bytes memory late = _pqSign(verifierPk, m.tickDigest(TID, 1, dl));
        vm.expectRevert(OnceMetered.NotRefundable.selector);
        m.releaseTick(TID, 1, dl, verifierPk, late);
        uint256 i0 = token.balanceOf(importer);
        m.refundRemaining(TID);
        assertEq(token.balanceOf(importer) - i0, TICK * 4);
        vm.expectRevert(OnceMetered.AlreadyClosed.selector);
        m.refundRemaining(TID);
    }

    function test_expiredSig_badParams_frozen() public {
        _open(TID);
        uint64 dl = uint64(block.timestamp + 10);
        bytes memory s = _pqSign(verifierPk, m.tickDigest(TID, 0, dl));
        vm.warp(block.timestamp + 11);
        vm.expectRevert(OnceMetered.SignatureExpired.selector);
        m.releaseTick(TID, 0, dl, verifierPk, s);
        vm.expectRevert(OnceMetered.BadParams.selector);
        m.openTicks(keccak256("x"), importer, EXP_ID, TICK, 11, PER, keccak256(verifierPk), OnceMetered.Auth(0, 0, 0, 0, 0));
        vm.expectRevert(OnceMetered.SessionExists.selector);
        m.openTicks(TID, importer, EXP_ID, TICK, N, PER, keccak256(verifierPk), OnceMetered.Auth(0, 0, 0, 0, 0));
    }

    function test_allTicksReleased_closes() public {
        _open(TID);
        for (uint8 i = 0; i < N; i++) _release(i);
        assertTrue(m.tickSessionOf(TID).closed);
        assertEq(token.balanceOf(address(m)), 0);
        vm.expectRevert(OnceMetered.AlreadyClosed.selector);
        m.refundRemaining(TID);
    }

    function _openFor(bytes32 id, uint256 a, uint8 n) internal {
        MockFiatToken(address(token)).mint(importer, a * n);
        OnceMetered.Auth memory au = _auth(id, a, n);
        m.openTicks(id, importer, EXP_ID, a, n, PER, keccak256(verifierPk), au);
    }

    function _runTicks(bytes32 id, uint8 n, uint8 pass) internal {
        uint64 dl = uint64(block.timestamp + 300);
        for (uint8 i = 0; i < pass; i++) m.releaseTick(id, i, dl, verifierPk, _pqSign(verifierPk, m.tickDigest(id, i, dl)));
        if (pass < n) {
            m.halt(id, pass, dl, verifierPk, _pqSign(verifierPk, m.tickFailDigest(id, pass, dl)));
            m.refundRemaining(id);
        }
    }

    function _sum() internal view returns (uint256) {
        return token.balanceOf(exporter) + token.balanceOf(feeReserve) + token.balanceOf(importer);
    }

    function testFuzz_conservation(uint8 n, uint8 pass, uint32 amt) public {
        n = uint8(bound(n, 1, 10));
        pass = uint8(bound(pass, 0, n));
        uint256 a = bound(amt, 1, 50_000);
        bytes32 id = keccak256(abi.encode(n, pass, a));
        _openFor(id, a, n);
        uint256 before = _sum();
        _runTicks(id, n, pass);
        assertEq(_sum() - before, a * n);
        assertEq(token.balanceOf(address(m)), 0);
    }
}
