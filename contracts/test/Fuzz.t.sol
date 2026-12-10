// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Base} from "./Base.t.sol";
import {OnceFinance} from "../src/OnceFinance.sol";
import {State} from "../src/interfaces/IOnce.sol";
import {MockFiatToken} from "./mocks/MockFiatToken.sol";

contract FuzzTest is Base {
    function _lender(uint256 i) internal returns (address l) {
        l = address(uint160(0x10000 + i));
        MockFiatToken(address(token)).mint(l, 1e12);
    }

    /// @dev Any sequence of contributions never exceeds target, escrow equals the sum, and the
    ///      exporter receives exactly `target` when (and only when) the target is reached.
    function testFuzz_contributions(uint256 target, uint8 n, uint256 seed) public {
        target = bound(target, 10, 900_000);
        n = uint8(bound(n, 1, 10));
        bytes32 id = _registerDemo();
        vm.prank(exporter);
        finance.openClaim(id, target, target + 1, uint64(block.timestamp + 1 hours), n);
        uint256 raised;
        for (uint256 i; i < n; ++i) {
            uint256 remaining = target - raised;
            if (remaining == 0) break;
            uint256 amt = i == n - 1 ? remaining : bound(uint256(keccak256(abi.encode(seed, i))), 1, remaining);
            address l = _lender(i);
            vm.startPrank(l);
            token.approve(address(finance), type(uint256).max);
            if (amt + raised > target) {
                vm.expectRevert(OnceFinance.OverTarget.selector);
                finance.contribute(id, amt);
            } else {
                finance.contribute(id, amt);
                raised += amt;
            }
            vm.stopPrank();
        }
        assertEq(raised, target);
        assertEq(token.balanceOf(exporter), target);
        assertEq(token.balanceOf(address(finance)), 0);
        assertEq(uint8(registry.stateOf(id)), uint8(State.Financed));
    }

    /// @dev Contributors beyond maxContributors are always rejected.
    function testFuzz_contributorCount(uint8 maxC, uint8 tries) public {
        maxC = uint8(bound(maxC, 1, 10));
        tries = uint8(bound(tries, 1, 12));
        bytes32 id = _registerDemo();
        vm.prank(exporter);
        finance.openClaim(id, 700_000, 735_000, uint64(block.timestamp + 1 hours), maxC);
        for (uint256 i; i < tries; ++i) {
            address l = _lender(i);
            vm.startPrank(l);
            token.approve(address(finance), 1);
            if (i >= maxC) vm.expectRevert(OnceFinance.TooManyContributors.selector);
            finance.contribute(id, 1);
            vm.stopPrank();
        }
        (address[] memory ls,) = finance.contributionsOf(id);
        assertLe(ls.length, maxC);
    }

    struct W {
        uint256 amount;
        uint256 fee;
        uint256 target;
        uint256 repayment;
        bytes32 id;
        address[3] ls;
        uint256[3] cs;
        uint256[3] before;
    }

    function _setupWaterfall(uint256 amount, uint256 target, uint256 premium, uint256 s1, uint256 s2)
        internal
        returns (W memory w)
    {
        w.amount = bound(amount, 1_000, 1e12);
        w.fee = w.amount * FEE_BPS / 10_000;
        w.target = bound(target, 3, (w.amount - w.fee) * 9 / 10);
        w.repayment = w.target + bound(premium, 1, w.amount - w.fee - w.target);
        uint256 c1 = bound(s1, 1, w.target - 2);
        uint256 c2 = bound(s2, 1, w.target - c1 - 1);
        w.cs = [c1, c2, w.target - c1 - c2];
        MockFiatToken(address(token)).mint(importer, w.amount);
        w.id = _register(_doc(BL, w.amount, 1));
        vm.prank(exporter);
        finance.openClaim(w.id, w.target, w.repayment, uint64(block.timestamp + 1 hours), 3);
        w.ls = [_lender(1), _lender(2), _lender(3)];
        for (uint256 i; i < 3; ++i) {
            vm.startPrank(w.ls[i]);
            token.approve(address(finance), w.cs[i]);
            finance.contribute(w.id, w.cs[i]);
            vm.stopPrank();
            w.before[i] = token.balanceOf(w.ls[i]);
        }
        _deliver(w.id);
    }

    /// @dev Waterfall: sum out == in, never more; lenders get floor(repayment*c/target); exporter gets the rest.
    function testFuzz_waterfall(uint256 amount, uint256 target, uint256 premium, uint256 s1, uint256 s2) public {
        W memory w = _setupWaterfall(amount, target, premium, s1, s2);
        uint256 imp0 = token.balanceOf(importer);
        uint256 exp0 = token.balanceOf(exporter);
        uint256 fee0 = token.balanceOf(feeReserve);
        _settle(w.id, keccak256("fuzz"));

        uint256 out;
        for (uint256 i; i < 3; ++i) {
            uint256 got = token.balanceOf(w.ls[i]) - w.before[i];
            assertEq(got, w.repayment * w.cs[i] / w.target);
            out += got;
        }
        assertLe(out, w.repayment);
        assertEq(token.balanceOf(feeReserve) - fee0, w.fee);
        out += w.fee + (token.balanceOf(exporter) - exp0);
        assertEq(out, w.amount, "sum out == in");
        assertEq(imp0 - token.balanceOf(importer), w.amount);
        assertEq(token.balanceOf(address(settlement)), 0);
    }
}
