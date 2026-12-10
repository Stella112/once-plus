// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Base} from "./Base.t.sol";
import {EthActMLDSA65Adapter} from "../src/adapters/EthActMLDSA65Adapter.sol";
import {OnceRegistry} from "../src/OnceRegistry.sol";
import {State} from "../src/interfaces/IOnce.sol";

/// @notice Full ONCE flow on a local fork of Aevum: REAL tUSD8 (FiatTokenV2 EIP-3009) and the REAL
///         eth-act ML-DSA-65 verifier, with ML-DSA-65 signatures produced by tools/mldsa/cli.ts via FFI.
///         `deal` is used only here, only on the fork.
/// Run: pnpm contracts:fork   (= forge test --ffi --match-contract ForkTest --fork-url <Aevum RPC> -vv)
contract ForkTest is Base {
    address internal constant TUSD8 = 0x456569838f1d43009A91ebA4263147Afd7233483;
    address internal constant MLDSA_VERIFIER = 0x3066c6fff86d50FcEC743A6CD9f363e710919919;

    bool internal forked;
    mapping(bytes32 => bytes32) internal seedOf; // keccak(pk) => test seed

    function setUp() public override {
        forked = block.chainid == 44005;
        if (!forked) return;
        carrier = vm.addr(carrierKey);
        importer = vm.addr(importerKey);
        lenderA = vm.addr(lenderAKey);
        carrierPk = _pk(keccak256("ONCE-FORK-TEST-CARRIER-SEED"));
        recoveryPk = _pk(keccak256("ONCE-FORK-TEST-RECOVERY-SEED"));
        verifierPk = _pk(keccak256("ONCE-FORK-TEST-VERIFIER-SEED"));
        _deploy(TUSD8, address(new EthActMLDSA65Adapter(MLDSA_VERIFIER)));
        deal(TUSD8, importer, 2_000_000);
        deal(TUSD8, lenderA, 1_000_000);
        deal(TUSD8, lenderB, 1_000_000);
        deal(TUSD8, lenderC, 1_000_000);
    }

    function _pk(bytes32 seed) internal returns (bytes memory pk) {
        string[] memory cmd = new string[](4);
        (cmd[0], cmd[1], cmd[2], cmd[3]) = ("node", "../tools/mldsa/cli.ts", "pk", vm.toString(seed));
        pk = vm.ffi(cmd);
        assertEq(pk.length, 1952);
        seedOf[keccak256(pk)] = seed;
    }

    function _pqSign(bytes memory pk, bytes32 digest) internal override returns (bytes memory sig) {
        bytes32 seed = seedOf[keccak256(pk)];
        require(seed != bytes32(0), "unknown test key");
        string[] memory cmd = new string[](5);
        (cmd[0], cmd[1], cmd[2], cmd[3], cmd[4]) =
            ("node", "../tools/mldsa/cli.ts", "sign", vm.toString(seed), vm.toString(digest));
        sig = vm.ffi(cmd);
        assertEq(sig.length, 3309);
    }

    function test_fork_fullDemoFlow() public {
        vm.skip(!forked);
        assertEq(token.DOMAIN_SEPARATOR(), 0x7838e6c46f8f9874236c9747d9896552a03d22c7c3e701b198879de2cb658022);

        uint256 g = gasleft();
        bytes32 id = _registerDemo(); // real ML-DSA-65 verification on-chain
        emit log_named_uint("registerDocument gas (incl. ML-DSA verify)", g - gasleft());
        assertEq(registry.controllerOf(id), exporter);

        _openClaim(id);
        _fund(id);
        assertEq(token.balanceOf(exporter), TARGET);
        _deliver(id);

        uint256[5] memory before =
            [token.balanceOf(lenderA), token.balanceOf(lenderB), token.balanceOf(lenderC), token.balanceOf(feeReserve), token.balanceOf(exporter)];
        g = gasleft();
        _settle(id, keccak256("fork-attempt-1")); // real EIP-3009 receiveWithAuthorization
        emit log_named_uint("settle gas (5 payouts)", g - gasleft());

        assertEq(token.balanceOf(lenderA) - before[0], 420_000);
        assertEq(token.balanceOf(lenderB) - before[1], 210_000);
        assertEq(token.balanceOf(lenderC) - before[2], 105_000);
        assertEq(token.balanceOf(feeReserve) - before[3], 10_000);
        assertEq(token.balanceOf(exporter) - before[4], 255_000);
        assertEq(registry.controllerOf(id), importer);
        assertEq(uint8(registry.stateOf(id)), uint8(State.Settled));
    }

    function test_fork_secondClaimAndForgedPqKeyRejected() public {
        vm.skip(!forked);
        bytes32 id = _registerDemo();
        // a real ML-DSA signature with the wrong key is rejected by pinning; a tampered one by the verifier
        bytes memory otherPk = _pk(keccak256("ONCE-FORK-TEST-ATTACKER-SEED"));
        bytes32 digest = registry.documentDigest(_doc("BL9001", AMOUNT, 1));
        bytes memory e = _ecdsa(carrierKey, digest);
        bytes memory forged = _pqSign(otherPk, digest);
        vm.expectRevert(OnceRegistry.BadPqKey.selector);
        registry.registerDocument(_doc("BL9001", AMOUNT, 1), e, otherPk, forged, bytes32(0));
        bytes memory good = _pqSign(carrierPk, digest);
        good[100] ^= 0x01;
        vm.expectRevert(OnceRegistry.BadPqSignature.selector);
        registry.registerDocument(_doc("BL9001", AMOUNT, 1), e, carrierPk, good, bytes32(0));
        _openClaim(id);
        vm.prank(exporter);
        vm.expectRevert();
        finance.openClaim(id, TARGET, REPAYMENT, uint64(block.timestamp + 1 hours), 10);
    }

    function test_fork_remediRefundByAttestation() public {
        vm.skip(!forked);
        bytes32 r = _register(_doc(BL_REMEDI, 200_000, 1));
        _deposit(r, keccak256("fork-dep"));
        uint256 before = token.balanceOf(importer);
        uint64 dl = uint64(block.timestamp + 1 hours);
        settlement.refund(r, dl, verifierPk, _failureSig(r, dl)); // real ML-DSA attestation
        assertEq(token.balanceOf(importer) - before, 200_000);
        assertEq(uint8(registry.stateOf(r)), uint8(State.Refunded));
    }

    function test_fork_rerouteWithRealRecoveryKey() public {
        vm.skip(!forked);
        uint64 dl = uint64(block.timestamp + 1 hours);
        identity.requestReroute(EXP_ID, exporterNew, dl, recoveryPk, _rerouteSig(exporterNew, dl));
        vm.prank(approver);
        identity.approveReroute(EXP_ID);
        vm.warp(block.timestamp + DELAY);
        identity.executeReroute(EXP_ID);
        assertEq(identity.payoutOf(EXP_ID), exporterNew);
    }
}
