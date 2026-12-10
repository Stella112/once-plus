// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Test} from "forge-std/Test.sol";
import {OncePQAccount, PackedUserOperation} from "../src/account/OncePQAccount.sol";
import {IPQVerifier} from "../src/interfaces/IPQVerifier.sol";

/// UNIT TESTS ONLY: a 3,309-byte "signature" is valid iff its first 32 bytes = keccak256(pk, message).
contract LenMockPQ is IPQVerifier {
    function verify(bytes calldata pk, bytes calldata m, bytes calldata s) external pure returns (bool) {
        return s.length == 3309 && bytes32(s[:32]) == keccak256(abi.encodePacked(pk, m));
    }
}

contract Target {
    uint256 public x;
    function set(uint256 v) external { x = v; }
}

contract PQAccountTest is Test {
    OncePQAccount acct;
    LenMockPQ v;
    Target t;
    address ep = address(0xE7);
    bytes pk;

    function setUp() public {
        pk = new bytes(1952);
        pk[0] = 0x42;
        v = new LenMockPQ();
        acct = new OncePQAccount(ep, address(v), keccak256(pk));
        t = new Target();
        vm.deal(address(acct), 1 ether);
    }

    function _op(bytes memory sig) internal view returns (PackedUserOperation memory op) {
        op.sender = address(acct);
        op.signature = sig;
    }

    function _sig(bytes memory key, bytes32 h) internal pure returns (bytes memory s) {
        bytes memory body = new bytes(3309);
        bytes32 tag = keccak256(abi.encodePacked(key, abi.encodePacked(h)));
        for (uint256 i = 0; i < 32; i++) body[i] = tag[i];
        s = bytes.concat(key, body);
    }

    function test_validSignatureAndPrefund() public {
        bytes32 h = keccak256("op");
        uint256 before = ep.balance;
        vm.prank(ep);
        assertEq(acct.validateUserOp(_op(_sig(pk, h)), h, 0.01 ether), 0);
        assertEq(ep.balance - before, 0.01 ether);
    }

    function test_wrongHash_fails() public {
        vm.prank(ep);
        assertEq(acct.validateUserOp(_op(_sig(pk, keccak256("a"))), keccak256("b"), 0), 1);
    }

    function test_unpinnedKey_fails() public {
        bytes memory other = new bytes(1952);
        bytes32 h = keccak256("op");
        vm.prank(ep);
        assertEq(acct.validateUserOp(_op(_sig(other, h)), h, 0), 1);
    }

    function test_badLength_fails() public {
        vm.prank(ep);
        assertEq(acct.validateUserOp(_op(hex"1234"), bytes32(0), 0), 1);
    }

    function test_onlyEntryPoint() public {
        vm.expectRevert(OncePQAccount.NotEntryPoint.selector);
        acct.validateUserOp(_op(""), bytes32(0), 0);
        vm.expectRevert(OncePQAccount.NotEntryPoint.selector);
        acct.execute(address(t), 0, abi.encodeCall(Target.set, (1)));
    }

    function test_executeAndBatch() public {
        vm.prank(ep);
        acct.execute(address(t), 0, abi.encodeCall(Target.set, (7)));
        assertEq(t.x(), 7);
        address[] memory to = new address[](2);
        uint256[] memory val = new uint256[](2);
        bytes[] memory data = new bytes[](2);
        to[0] = address(t); to[1] = address(t);
        data[0] = abi.encodeCall(Target.set, (8)); data[1] = abi.encodeCall(Target.set, (9));
        vm.prank(ep);
        acct.executeBatch(to, val, data);
        assertEq(t.x(), 9);
        vm.prank(ep);
        vm.expectRevert(OncePQAccount.LengthMismatch.selector);
        acct.executeBatch(to, new uint256[](1), data);
    }

    function test_constructorZero() public {
        vm.expectRevert(OncePQAccount.ZeroAddress.selector);
        new OncePQAccount(address(0), address(v), bytes32(uint256(1)));
    }
}
