// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Base} from "./Base.t.sol";
import {OnceFinance} from "../src/OnceFinance.sol";
import {State, Claim} from "../src/interfaces/IOnce.sol";

contract FinanceTest is Base {
    bytes32 internal id;

    function setUp() public override {
        super.setUp();
        id = _registerDemo();
    }

    function test_constructor_zero() public {
        vm.expectRevert(OnceFinance.ZeroAddress.selector);
        new OnceFinance(address(0), address(identity), address(token));
    }

    function test_openClaim_success() public {
        _openClaim(id);
        Claim memory c = finance.claimOf(id);
        assertTrue(c.exists);
        assertEq(c.target, TARGET);
        assertEq(c.repayment, REPAYMENT);
        assertEq(uint8(registry.stateOf(id)), uint8(State.FinancingOpen));
    }

    function test_openClaim_reverts() public {
        uint64 exp = uint64(block.timestamp + 30 minutes);
        vm.prank(stranger);
        vm.expectRevert(OnceFinance.NotExporter.selector);
        finance.openClaim(id, TARGET, REPAYMENT, exp, 10);

        vm.startPrank(exporter);
        vm.expectRevert(OnceFinance.BadTerms.selector); // repayment <= target
        finance.openClaim(id, TARGET, TARGET, exp, 10);
        vm.expectRevert(OnceFinance.BadTerms.selector); // zero target
        finance.openClaim(id, 0, REPAYMENT, exp, 10);
        vm.expectRevert(OnceFinance.BadTerms.selector); // repayment + fee > amount
        finance.openClaim(id, TARGET, AMOUNT, exp, 10);
        vm.expectRevert(OnceFinance.BadTerms.selector); // expiry in the past
        finance.openClaim(id, TARGET, REPAYMENT, uint64(block.timestamp), 10);
        vm.expectRevert(OnceFinance.BadTerms.selector); // > 10 contributors
        finance.openClaim(id, TARGET, REPAYMENT, exp, 11);
        vm.expectRevert(OnceFinance.BadTerms.selector); // zero contributors
        finance.openClaim(id, TARGET, REPAYMENT, exp, 0);
        vm.stopPrank();

        vm.expectRevert(abi.encodeWithSelector(OnceFinance.BadState.selector, State.None));
        finance.openClaim(keccak256("none"), TARGET, REPAYMENT, exp, 10);
    }

    function test_contribute_funds_exporter_in_same_tx() public {
        _openClaim(id);
        _contribute(id, lenderA, 400_000);
        _contribute(id, lenderB, 200_000);
        assertEq(token.balanceOf(address(finance)), 600_000);
        uint256 before = token.balanceOf(exporter);
        _contribute(id, lenderC, 100_000);
        assertEq(token.balanceOf(exporter) - before, TARGET);
        assertEq(token.balanceOf(address(finance)), 0);
        assertEq(uint8(registry.stateOf(id)), uint8(State.Financed));
        assertTrue(finance.claimOf(id).funded);
        (address[] memory ls, uint256[] memory amts) = finance.contributionsOf(id);
        assertEq(ls.length, 3);
        assertEq(ls[0], lenderA);
        assertEq(amts[0], 400_000);
        assertEq(finance.contributionOf(id, lenderB), 200_000);
    }

    function test_contribute_same_lender_twice_counts_once() public {
        _openClaim(id);
        _contribute(id, lenderA, 100_000);
        _contribute(id, lenderA, 100_000);
        (address[] memory ls,) = finance.contributionsOf(id);
        assertEq(ls.length, 1);
        assertEq(finance.contributionOf(id, lenderA), 200_000);
    }

    function test_contribute_reverts() public {
        vm.expectRevert(abi.encodeWithSelector(OnceFinance.BadState.selector, State.Registered));
        finance.contribute(id, 1);
        _openClaim(id);
        vm.prank(lenderA);
        vm.expectRevert(OnceFinance.ZeroAmount.selector);
        finance.contribute(id, 0);
        vm.warp(block.timestamp + 30 minutes);
        vm.prank(lenderA);
        vm.expectRevert(OnceFinance.ClaimExpiredError.selector);
        finance.contribute(id, 1);
    }

    function test_contribute_with_permit() public {
        _openClaim(id);
        uint256 amt = 400_000;
        uint256 deadline = block.timestamp + 1 hours;
        bytes32 structHash = keccak256(
            abi.encode(
                keccak256("Permit(address owner,address spender,uint256 value,uint256 nonce,uint256 deadline)"),
                lenderA,
                address(finance),
                amt,
                0,
                deadline
            )
        );
        (uint8 v, bytes32 r, bytes32 s) =
            vm.sign(lenderAKey, keccak256(abi.encodePacked("\x19\x01", token.DOMAIN_SEPARATOR(), structHash)));
        vm.prank(lenderA);
        finance.contribute(id, amt, deadline, v, r, s);
        assertEq(finance.contributionOf(id, lenderA), amt);

        // a failed permit is ignored; without allowance the transfer itself reverts
        vm.prank(lenderB);
        vm.expectRevert();
        finance.contribute(id, 1, deadline, v, r, s);
    }

    function test_withdrawExpired() public {
        _openClaim(id);
        _contribute(id, lenderA, 400_000);
        _contribute(id, lenderB, 200_000);
        vm.prank(lenderA);
        vm.expectRevert(OnceFinance.NotExpired.selector);
        finance.withdrawExpired(id);

        vm.warp(block.timestamp + 30 minutes);
        uint256 a0 = token.balanceOf(lenderA);
        vm.prank(lenderA);
        finance.withdrawExpired(id);
        assertEq(token.balanceOf(lenderA) - a0, 400_000);
        assertEq(uint8(registry.stateOf(id)), uint8(State.FinancingExpired));
        assertTrue(finance.hasWithdrawn(id, lenderA));

        vm.prank(lenderA);
        vm.expectRevert(OnceFinance.NothingToWithdraw.selector);
        finance.withdrawExpired(id);
        vm.prank(stranger);
        vm.expectRevert(OnceFinance.NothingToWithdraw.selector);
        finance.withdrawExpired(id);

        vm.prank(lenderB);
        finance.withdrawExpired(id);
        assertEq(token.balanceOf(address(finance)), 0);
    }

    function test_withdrawExpired_firstCallerWithNothing_onlyTransitions() public {
        _openClaim(id);
        vm.warp(block.timestamp + 30 minutes);
        vm.prank(stranger);
        finance.withdrawExpired(id);
        assertEq(uint8(registry.stateOf(id)), uint8(State.FinancingExpired));
    }

    function test_withdrawExpired_reverts() public {
        vm.expectRevert(OnceFinance.NoClaim.selector);
        finance.withdrawExpired(id);
        _openClaim(id);
        _fund(id);
        vm.warp(block.timestamp + 1 days);
        vm.prank(lenderA);
        vm.expectRevert(abi.encodeWithSelector(OnceFinance.BadState.selector, State.Financed));
        finance.withdrawExpired(id);
    }
}
