// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Base} from "./Base.t.sol";
import {PaymentIdentity} from "../src/PaymentIdentity.sol";

contract IdentityTest is Base {
    function _request(address newPayout) internal {
        uint64 dl = uint64(block.timestamp + 1 hours);
        identity.requestReroute(EXP_ID, newPayout, dl, recoveryPk, _rerouteSig(newPayout, dl));
    }

    function test_constructor_zero() public {
        vm.expectRevert(PaymentIdentity.ZeroAddress.selector);
        new PaymentIdentity(address(0), 60);
    }

    function test_register() public {
        PaymentIdentity.Identity memory idn = identity.identityOf(EXP_ID);
        assertEq(idn.operator, exporter);
        assertEq(idn.payout, exporter);
        assertEq(idn.approver, approver);
        assertEq(identity.payoutOf(EXP_ID), exporter);
        vm.expectRevert(PaymentIdentity.ZeroAddress.selector);
        identity.register(keccak256("x"), address(0), keccak256("r"), approver);
        vm.expectRevert(PaymentIdentity.UnknownIdentity.selector);
        identity.payoutOf(keccak256("x"));
    }

    function test_reroute_full_flow() public {
        _request(exporterNew);
        assertTrue(identity.isFrozen(EXP_ID));
        vm.expectRevert(PaymentIdentity.IdentityFrozen.selector);
        identity.payoutOf(EXP_ID);
        assertEq(identity.pendingRerouteOf(EXP_ID).newPayout, exporterNew);

        vm.prank(approver);
        identity.approveReroute(EXP_ID);
        vm.warp(block.timestamp + DELAY);
        vm.expectEmit(true, false, false, true);
        emit PaymentIdentity.RerouteExecuted(EXP_ID, exporter, exporterNew, 1);
        identity.executeReroute(EXP_ID);

        assertFalse(identity.isFrozen(EXP_ID));
        assertEq(identity.payoutOf(EXP_ID), exporterNew);
        assertEq(identity.identityOf(EXP_ID).nonce, 1);
    }

    function test_reroute_cancel_burns_nonce() public {
        uint64 dl = uint64(block.timestamp + 1 hours);
        bytes memory sig = _rerouteSig(exporterNew, dl);
        identity.requestReroute(EXP_ID, exporterNew, dl, recoveryPk, sig);
        vm.prank(stranger);
        vm.expectRevert(PaymentIdentity.NotApprover.selector);
        identity.cancelReroute(EXP_ID);
        vm.prank(approver);
        identity.cancelReroute(EXP_ID);
        assertFalse(identity.isFrozen(EXP_ID));
        assertEq(identity.payoutOf(EXP_ID), exporter);
        // the cancelled request's signature cannot be replayed (nonce moved on)
        vm.expectRevert(PaymentIdentity.BadPqSignature.selector);
        identity.requestReroute(EXP_ID, exporterNew, dl, recoveryPk, sig);
    }

    function test_reroute_reverts() public {
        uint64 dl = uint64(block.timestamp + 1 hours);
        vm.expectRevert(PaymentIdentity.UnknownIdentity.selector);
        identity.requestReroute(keccak256("x"), exporterNew, dl, recoveryPk, hex"");
        vm.expectRevert(PaymentIdentity.BadPayout.selector);
        identity.requestReroute(EXP_ID, exporter, dl, recoveryPk, hex"");
        vm.expectRevert(PaymentIdentity.BadPayout.selector);
        identity.requestReroute(EXP_ID, address(0), dl, recoveryPk, hex"");
        vm.expectRevert(PaymentIdentity.SignatureExpired.selector);
        identity.requestReroute(EXP_ID, exporterNew, uint64(block.timestamp - 1), recoveryPk, hex"");
        vm.expectRevert(PaymentIdentity.BadPqSignature.selector);
        identity.requestReroute(EXP_ID, exporterNew, dl, recoveryPk, hex"00");

        vm.expectRevert(PaymentIdentity.NoPendingReroute.selector);
        identity.approveReroute(EXP_ID);
        vm.expectRevert(PaymentIdentity.NoPendingReroute.selector);
        identity.executeReroute(EXP_ID);
        vm.expectRevert(PaymentIdentity.NoPendingReroute.selector);
        identity.cancelReroute(EXP_ID);

        _request(exporterNew);
        vm.expectRevert(PaymentIdentity.ReroutePending.selector);
        identity.requestReroute(EXP_ID, makeAddr("other"), dl, recoveryPk, hex"");
        vm.prank(stranger);
        vm.expectRevert(PaymentIdentity.NotApprover.selector);
        identity.approveReroute(EXP_ID);
    }

    function test_domainSeparator() public view {
        assertEq(
            identity.domainSeparator(),
            keccak256(
                abi.encode(
                    keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"),
                    keccak256("ONCE PaymentIdentity"),
                    keccak256("1"),
                    block.chainid,
                    address(identity)
                )
            )
        );
    }
}
