// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Base} from "./Base.t.sol";
import {OnceSettlement} from "../src/OnceSettlement.sol";
import {State, Shipment} from "../src/interfaces/IOnce.sol";

contract SettlementTest is Base {
    bytes32 internal id;

    function setUp() public override {
        super.setUp();
        id = _registerDemo();
    }

    function test_constructor_checks() public {
        vm.expectRevert(OnceSettlement.ZeroAddress.selector);
        new OnceSettlement(address(0), address(1), address(1), address(1), address(1), 100, address(1), address(1), bytes32(uint256(1)));
        vm.expectRevert(OnceSettlement.FeeTooHigh.selector);
        new OnceSettlement(address(1), address(1), address(1), address(1), address(1), 1001, address(1), address(1), bytes32(uint256(1)));
    }

    /// @dev Brief demo numbers: 1.000 in → 0.42 / 0.21 / 0.105 / 0.01 / 0.255 out, control to importer.
    function test_demo_five_payouts() public {
        _openClaim(id);
        _fund(id);
        _deliver(id);
        assertEq(uint8(registry.stateOf(id)), uint8(State.Delivered));

        uint256 a = token.balanceOf(lenderA);
        uint256 b = token.balanceOf(lenderB);
        uint256 c = token.balanceOf(lenderC);
        uint256 e = token.balanceOf(exporter);
        uint256 i = token.balanceOf(importer);

        (address[] memory ls, uint256[] memory amts, uint256 fee, uint256 exp) = settlement.previewWaterfall(id, AMOUNT);
        assertEq(ls.length, 3);
        assertEq(amts[0], 420_000);
        assertEq(fee, 10_000);
        assertEq(exp, 255_000);

        vm.expectEmit(true, true, false, true);
        emit OnceSettlement.Distribution(id, 0, lenderA, 420_000, OnceSettlement.Kind.Lender);
        vm.expectEmit(true, true, false, true);
        emit OnceSettlement.Distribution(id, 1, lenderB, 210_000, OnceSettlement.Kind.Lender);
        vm.expectEmit(true, true, false, true);
        emit OnceSettlement.Distribution(id, 2, lenderC, 105_000, OnceSettlement.Kind.Lender);
        vm.expectEmit(true, true, false, true);
        emit OnceSettlement.Distribution(id, 3, feeReserve, 10_000, OnceSettlement.Kind.FeeReserve);
        vm.expectEmit(true, true, false, true);
        emit OnceSettlement.Distribution(id, 4, exporter, 255_000, OnceSettlement.Kind.Exporter);
        vm.expectEmit(true, true, false, false);
        emit OnceSettlement.ControlTransferred(id, importer);
        _settle(id, keccak256("attempt-1"));

        assertEq(token.balanceOf(lenderA) - a, 420_000);
        assertEq(token.balanceOf(lenderB) - b, 210_000);
        assertEq(token.balanceOf(lenderC) - c, 105_000);
        assertEq(token.balanceOf(feeReserve), 10_000);
        assertEq(token.balanceOf(exporter) - e, 255_000);
        assertEq(i - token.balanceOf(importer), AMOUNT);
        assertEq(token.balanceOf(address(settlement)), 0);
        assertEq(registry.controllerOf(id), importer);
        assertEq(uint8(registry.stateOf(id)), uint8(State.Settled));
    }

    function test_unfinanced_settlement_fee_and_exporter_only() public {
        _deliver(id);
        _settle(id, keccak256("a"));
        assertEq(token.balanceOf(feeReserve), 10_000);
        assertEq(token.balanceOf(exporter), 990_000);
        assertEq(registry.controllerOf(id), importer);
        (address[] memory ls,,, uint256 exp) = settlement.previewWaterfall(id, AMOUNT);
        assertEq(ls.length, 0);
        assertEq(exp, 990_000);
    }

    function test_deposit_then_release() public {
        _deposit(id, keccak256("dep"));
        assertEq(settlement.escrowOf(id), AMOUNT);
        assertEq(token.balanceOf(address(settlement)), AMOUNT);
        (uint256 vb, uint8 v, bytes32 r, bytes32 s) = _authArgs(id, keccak256("dep2"));
        vm.expectRevert(OnceSettlement.AlreadyEscrowed.selector);
        settlement.deposit(id, keccak256("dep2"), 0, vb, v, r, s);

        vm.expectRevert(abi.encodeWithSelector(OnceSettlement.BadState.selector, State.Registered));
        settlement.release(id);
        _deliver(id);
        // settle must not double-charge an escrowed shipment
        (vb, v, r, s) = _authArgs(id, keccak256("x"));
        vm.expectRevert(OnceSettlement.AlreadyEscrowed.selector);
        settlement.settle(id, keccak256("x"), 0, vb, v, r, s);

        vm.prank(stranger);
        settlement.release(id);
        assertEq(settlement.escrowOf(id), 0);
        assertEq(token.balanceOf(exporter), 990_000);
        assertEq(uint8(registry.stateOf(id)), uint8(State.Settled));
    }

    function test_deposit_during_financing_then_release_pays_lenders() public {
        _openClaim(id);
        _deposit(id, keccak256("dep"));
        _fund(id);
        _deliver(id);
        settlement.release(id);
        assertEq(token.balanceOf(feeReserve), 10_000);
        assertEq(token.balanceOf(lenderC), 1_000_000 - 100_000 + 105_000);
    }

    function test_release_reverts() public {
        _deliver(id);
        vm.expectRevert(OnceSettlement.NoEscrow.selector);
        settlement.release(id);
    }

    function test_deposit_bad_state() public {
        _deliver(id);
        (uint256 vb, uint8 v, bytes32 r, bytes32 s) = _authArgs(id, keccak256("late"));
        vm.expectRevert(abi.encodeWithSelector(OnceSettlement.BadState.selector, State.Delivered));
        settlement.deposit(id, keccak256("late"), 0, vb, v, r, s);
    }

    function test_confirmDelivery_reverts() public {
        uint64 dl = uint64(block.timestamp + 1 hours);
        bytes memory sig = _deliverySig(id, dl);
        vm.expectRevert(OnceSettlement.SignatureExpired.selector);
        settlement.confirmDelivery(id, uint64(block.timestamp - 1), sig);
        bytes memory wrongSigner = _ecdsa(importerKey, settlement.deliveryDigest(id, 1, dl));
        vm.expectRevert(OnceSettlement.BadEcdsaSignature.selector);
        settlement.confirmDelivery(id, dl, wrongSigner);
        vm.expectRevert(OnceSettlement.BadEcdsaSignature.selector);
        settlement.confirmDelivery(id, dl, hex"00");
        vm.prank(admin);
        registry.setCarrierActive(CARRIER_ID, false);
        vm.expectRevert(OnceSettlement.CarrierInactive.selector);
        settlement.confirmDelivery(id, dl, sig);
        vm.prank(admin);
        registry.setCarrierActive(CARRIER_ID, true);
        _openClaim(id); // FinancingOpen is not deliverable
        vm.expectRevert(abi.encodeWithSelector(OnceSettlement.BadState.selector, State.FinancingOpen));
        settlement.confirmDelivery(id, dl, sig);
    }

    function test_settle_requires_delivered() public {
        (uint256 vb, uint8 v, bytes32 r, bytes32 s) = _authArgs(id, keccak256("a"));
        vm.expectRevert(abi.encodeWithSelector(OnceSettlement.BadState.selector, State.Registered));
        settlement.settle(id, keccak256("a"), 0, vb, v, r, s);
    }

    function test_nonce_derivation() public view {
        bytes32 attempt = keccak256("attempt");
        assertEq(
            settlement.authorizationNonce(id, 1, importer, AMOUNT, attempt),
            keccak256(
                abi.encode(keccak256("ONCE_SETTLEMENT_V1"), block.chainid, address(settlement), id, uint32(1), importer, AMOUNT, attempt)
            )
        );
    }

    function test_domainSeparator() public view {
        assertEq(
            settlement.domainSeparator(),
            keccak256(
                abi.encode(
                    keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"),
                    keccak256("ONCE Settlement"),
                    keccak256("1"),
                    block.chainid,
                    address(settlement)
                )
            )
        );
    }

    // ---------------------------------------------------------------- refunds (Remedi)

    function test_refund_by_verifier_attestation() public {
        bytes32 r = _register(_doc(BL_REMEDI, 200_000, 1));
        _deposit(r, keccak256("dep"));
        uint256 before = token.balanceOf(importer);
        uint64 dl = uint64(block.timestamp + 1 hours);
        vm.expectEmit(true, true, false, true);
        emit OnceSettlement.Refunded(r, importer, 200_000, true);
        settlement.refund(r, dl, verifierPk, _failureSig(r, dl));
        assertEq(token.balanceOf(importer) - before, 200_000);
        assertEq(uint8(registry.stateOf(r)), uint8(State.Refunded));
        assertEq(settlement.escrowOf(r), 0);
    }

    function test_refund_after_verifyDeadline_needs_no_attestation() public {
        _deposit(id, keccak256("dep"));
        vm.warp(registry.getShipment(id).verifyDeadline + 1);
        settlement.refund(id, 0, "", "");
        assertEq(uint8(registry.stateOf(id)), uint8(State.Refunded));
    }

    function test_refund_after_expired_claim() public {
        _openClaim(id);
        _deposit(id, keccak256("dep"));
        vm.warp(block.timestamp + 30 minutes);
        finance.withdrawExpired(id);
        uint64 dl = uint64(block.timestamp + 1 hours);
        settlement.refund(id, dl, verifierPk, _failureSig(id, dl));
        assertEq(uint8(registry.stateOf(id)), uint8(State.Refunded));
    }

    function test_refund_reverts() public {
        uint64 dl = uint64(block.timestamp + 1 hours);
        vm.expectRevert(OnceSettlement.NoEscrow.selector);
        settlement.refund(id, dl, verifierPk, "");
        _deposit(id, keccak256("dep"));
        vm.expectRevert(OnceSettlement.SignatureExpired.selector);
        settlement.refund(id, uint64(block.timestamp - 1), verifierPk, "");
        bytes memory wrongKeySig = _pqSign(carrierPk, settlement.failureDigest(id, 1, dl));
        vm.expectRevert(OnceSettlement.BadPqKey.selector);
        settlement.refund(id, dl, carrierPk, wrongKeySig);
        vm.expectRevert(OnceSettlement.BadPqSignature.selector);
        settlement.refund(id, dl, verifierPk, hex"00");
    }

    // ---------------------------------------------------------------- disputes

    function _financedPastDeadline() internal {
        _openClaim(id);
        _fund(id);
        vm.warp(registry.getShipment(id).verifyDeadline + 1);
    }

    function test_dispute_resolved_delivered_without_escrow() public {
        _financedPastDeadline();
        vm.prank(lenderB);
        settlement.openDispute(id);
        assertEq(uint8(registry.stateOf(id)), uint8(State.Disputed));
        vm.prank(admin);
        settlement.resolveDispute(id, true);
        assertEq(uint8(registry.stateOf(id)), uint8(State.Delivered));
        _settle(id, keccak256("after-dispute"));
        assertEq(uint8(registry.stateOf(id)), uint8(State.Settled));
    }

    function test_dispute_resolved_delivered_with_escrow() public {
        _openClaim(id);
        _deposit(id, keccak256("dep"));
        _fund(id);
        vm.warp(registry.getShipment(id).verifyDeadline + 1);
        vm.prank(importer);
        settlement.openDispute(id);
        vm.prank(admin);
        settlement.resolveDispute(id, true);
        assertEq(uint8(registry.stateOf(id)), uint8(State.Settled));
        assertEq(token.balanceOf(feeReserve), 10_000);
        assertEq(registry.controllerOf(id), importer);
    }

    function test_dispute_default_returns_escrow() public {
        _openClaim(id);
        _deposit(id, keccak256("dep"));
        _fund(id);
        vm.warp(registry.getShipment(id).verifyDeadline + 1);
        vm.prank(importer);
        settlement.openDispute(id);
        uint256 before = token.balanceOf(importer);
        vm.expectEmit(true, false, false, true);
        emit OnceSettlement.Defaulted(id, REPAYMENT);
        vm.prank(admin);
        settlement.resolveDispute(id, false);
        assertEq(uint8(registry.stateOf(id)), uint8(State.Defaulted));
        assertEq(token.balanceOf(importer) - before, AMOUNT);
    }

    function test_dispute_default_without_escrow() public {
        _financedPastDeadline();
        vm.prank(importer);
        settlement.openDispute(id);
        vm.prank(admin);
        settlement.resolveDispute(id, false);
        assertEq(uint8(registry.stateOf(id)), uint8(State.Defaulted));
    }

    function test_dispute_reverts() public {
        vm.expectRevert(abi.encodeWithSelector(OnceSettlement.BadState.selector, State.Registered));
        settlement.openDispute(id);
        _openClaim(id);
        _fund(id);
        vm.prank(importer);
        vm.expectRevert(OnceSettlement.TooEarly.selector);
        settlement.openDispute(id);
        vm.warp(registry.getShipment(id).verifyDeadline + 1);
        vm.prank(stranger);
        vm.expectRevert(OnceSettlement.NotParty.selector);
        settlement.openDispute(id);
        vm.prank(stranger);
        vm.expectRevert(OnceSettlement.NotArbiter.selector);
        settlement.resolveDispute(id, true);
        vm.prank(admin);
        vm.expectRevert(abi.encodeWithSelector(OnceSettlement.BadState.selector, State.Financed));
        settlement.resolveDispute(id, true);
    }

    function test_dispute_resolution_blocked_while_frozen() public {
        _openClaim(id);
        _deposit(id, keccak256("dep"));
        _fund(id);
        vm.warp(registry.getShipment(id).verifyDeadline + 1);
        vm.prank(importer);
        settlement.openDispute(id);
        uint64 dl = uint64(block.timestamp + 1 hours);
        identity.requestReroute(EXP_ID, exporterNew, dl, recoveryPk, _rerouteSig(exporterNew, dl));
        vm.prank(admin);
        vm.expectRevert(OnceSettlement.IdentityFrozen.selector);
        settlement.resolveDispute(id, true);
    }

    function test_release_blocked_while_frozen() public {
        _deposit(id, keccak256("dep"));
        _deliver(id);
        uint64 dl = uint64(block.timestamp + 1 hours);
        identity.requestReroute(EXP_ID, exporterNew, dl, recoveryPk, _rerouteSig(exporterNew, dl));
        vm.expectRevert(OnceSettlement.IdentityFrozen.selector);
        settlement.release(id);
    }

    function test_settlement_after_reroute_pays_new_payout() public {
        uint64 dl = uint64(block.timestamp + 1 hours);
        identity.requestReroute(EXP_ID, exporterNew, dl, recoveryPk, _rerouteSig(exporterNew, dl));
        vm.prank(approver);
        identity.approveReroute(EXP_ID);
        vm.warp(block.timestamp + DELAY);
        identity.executeReroute(EXP_ID);
        _deliver(id);
        _settle(id, keccak256("a"));
        assertEq(token.balanceOf(exporterNew), 990_000);
        assertEq(token.balanceOf(exporter), 0);
    }
}
