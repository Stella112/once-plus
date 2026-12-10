// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Base} from "./Base.t.sol";
import {OnceMetered} from "../src/OnceMetered.sol";

contract OnceMeteredTest is Base {
    OnceMetered metered;
    bytes32 constant SID = keccak256("SESSION-1");
    uint64 constant DUR = 120;
    uint256 constant AMT = 120_000; // 0.120000 tUSD8

    function setUp() public override {
        super.setUp();
        metered = new OnceMetered(address(token), address(identity), address(pqv), feeReserve, FEE_BPS);
    }

    function _sig(uint256 key, bytes32 id, uint64 dur, uint256 amt, uint256 vb) internal view returns (uint8 v, bytes32 r, bytes32 s) {
        address from = vm.addr(key);
        bytes32 nonce = metered.authorizationNonce(id, from, EXP_ID, dur, amt);
        bytes32 sh = keccak256(abi.encode(RWA_TYPEHASH, from, address(metered), amt, 0, vb, nonce));
        (v, r, s) = vm.sign(key, keccak256(abi.encodePacked("\x19\x01", token.DOMAIN_SEPARATOR(), sh)));
    }

    function _open(bytes32 id, uint64 dur, uint256 amt) internal {
        uint256 vb = block.timestamp + 1 hours;
        (uint8 v, bytes32 r, bytes32 s) = _sig(importerKey, id, dur, amt, vb);
        vm.prank(makeAddr("relayer")); // anyone relays; the payer needs no gas
        metered.open(id, importer, EXP_ID, dur, amt, OnceMetered.Auth(0, vb, v, r, s));
    }

    function test_demoNumbers_stopAt40s() public {
        _open(SID, DUR, AMT);
        vm.warp(block.timestamp + 40);
        uint256 e0 = token.balanceOf(exporter);
        uint256 f0 = token.balanceOf(feeReserve);
        uint256 i0 = token.balanceOf(importer);
        vm.prank(importer);
        metered.stop(SID);
        assertEq(token.balanceOf(exporter) - e0, 39_600);
        assertEq(token.balanceOf(feeReserve) - f0, 400);
        assertEq(token.balanceOf(importer) - i0, 80_000);
        assertEq(token.balanceOf(address(metered)), 0);
    }

    function test_stopAtZero_refundsAll() public {
        _open(SID, DUR, AMT);
        uint256 i0 = token.balanceOf(importer);
        vm.prank(importer);
        metered.stop(SID);
        assertEq(token.balanceOf(importer) - i0, AMT);
    }

    function test_releaseAtEnd_and_notBefore() public {
        _open(SID, DUR, AMT);
        vm.expectRevert(OnceMetered.NotEnded.selector);
        metered.release(SID);
        vm.warp(block.timestamp + DUR + 5);
        uint256 e0 = token.balanceOf(exporter);
        metered.release(SID);
        assertEq(token.balanceOf(exporter) - e0, AMT - AMT * FEE_BPS / 10_000);
    }

    function test_sellerMayStop_strangerMayNot() public {
        _open(SID, DUR, AMT);
        vm.expectRevert(OnceMetered.NotParty.selector);
        vm.prank(makeAddr("stranger"));
        metered.stop(SID);
        vm.prank(exporter);
        metered.stop(SID);
    }

    function test_doubleStop_reverts() public {
        _open(SID, DUR, AMT);
        vm.prank(importer);
        metered.stop(SID);
        vm.expectRevert(OnceMetered.AlreadyClosed.selector);
        vm.prank(importer);
        metered.stop(SID);
    }

    function test_frozenPayout_blocksClose() public {
        _open(SID, DUR, AMT);
        uint64 dl = uint64(block.timestamp + 1 hours);
        address n = makeAddr("newPayout");
        identity.requestReroute(EXP_ID, n, dl, recoveryPk, _rerouteSig(n, dl));
        vm.warp(block.timestamp + DUR + 1);
        vm.expectRevert(OnceMetered.IdentityFrozen.selector);
        metered.release(SID);
    }

    function test_wrongPayer_reverts() public {
        uint256 vb = block.timestamp + 1 hours;
        (uint8 v, bytes32 r, bytes32 s) = _sig(lenderAKey, SID, DUR, AMT, vb); // signed by someone else
        vm.expectRevert();
        metered.open(SID, importer, EXP_ID, DUR, AMT, OnceMetered.Auth(0, vb, v, r, s));
    }

    function test_replay_reverts() public {
        _open(SID, DUR, AMT);
        uint256 vb = block.timestamp + 1 hours;
        (uint8 v, bytes32 r, bytes32 s) = _sig(importerKey, SID, DUR, AMT, vb);
        vm.expectRevert(OnceMetered.SessionExists.selector);
        metered.open(SID, importer, EXP_ID, DUR, AMT, OnceMetered.Auth(0, vb, v, r, s));
    }

    function testFuzz_conservation(uint256 amt, uint64 dur, uint64 at) public {
        amt = bound(amt, 1, 5_000_000);
        dur = uint64(bound(dur, 1, 30 days));
        at = uint64(bound(at, 0, uint256(dur) * 2));
        uint256 before = token.balanceOf(importer) + token.balanceOf(exporter) + token.balanceOf(feeReserve);
        _open(SID, dur, amt);
        vm.warp(block.timestamp + at);
        vm.prank(importer);
        metered.stop(SID);
        assertEq(token.balanceOf(importer) + token.balanceOf(exporter) + token.balanceOf(feeReserve), before);
        assertEq(token.balanceOf(address(metered)), 0);
    }
}
