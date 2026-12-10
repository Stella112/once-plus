// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Test} from "forge-std/Test.sol";
import {QidMLDSAAdapter} from "../src/adapters/QidMLDSAAdapter.sol";

/// Mock with MLDSAKeyStore's interface and behaviour: keyId = keccak256(pk), reverts KeyNotExpanded until 6 rows done.
contract MockKeyStore {
    error KeyNotExpanded();
    error UnknownKey();
    mapping(bytes32 => uint8) public rows;
    mapping(bytes32 => bool) public known;
    mapping(bytes32 => bytes32) public validMsg; // keyId => keccak(message, sig) accepted

    function registerKey(bytes calldata pk) external returns (bytes32 id) { id = keccak256(pk); known[id] = true; }
    function expandRow(bytes32 id, uint256) external { if (!known[id]) revert UnknownKey(); rows[id]++; }
    function keyInfo(bytes32 id) external view returns (uint8, uint8, uint256, bool, address) { return (65, rows[id], 6, rows[id] >= 6, address(0)); }
    function accept(bytes32 id, bytes calldata m, bytes calldata s) external { validMsg[id] = keccak256(abi.encode(m, s)); }
    function verify(bytes32 id, bytes calldata m, bytes calldata s) external view returns (bool) {
        if (rows[id] < 6) revert KeyNotExpanded();
        return validMsg[id] == keccak256(abi.encode(m, s));
    }
}

contract QidAdapterTest is Test {
    MockKeyStore store;
    QidMLDSAAdapter a;
    bytes pk = new bytes(1952);
    bytes sig = new bytes(3309);
    bytes msg_ = abi.encodePacked(keccak256("digest"));

    function setUp() public {
        store = new MockKeyStore();
        a = new QidMLDSAAdapter(address(store));
        pk[0] = 0x01; sig[0] = 0x02;
    }

    function test_unexpandedKeyIsFalse_thenValidAfterExpansion() public {
        bytes32 id = a.prepareKey(pk);
        assertEq(id, keccak256(pk));
        store.accept(id, msg_, sig);
        assertFalse(a.verify(pk, msg_, sig)); // KeyNotExpanded → false, never valid
        assertFalse(a.keyReady(pk));
        for (uint256 r = 0; r < 6; r++) store.expandRow(id, r);
        assertTrue(a.keyReady(pk));
        assertTrue(a.verify(pk, msg_, sig));
    }

    function test_wrongMessageLengthsAndUnknownKey() public {
        bytes32 id = a.prepareKey(pk);
        for (uint256 r = 0; r < 6; r++) store.expandRow(id, r);
        store.accept(id, msg_, sig);
        assertFalse(a.verify(pk, abi.encodePacked(keccak256("other")), sig));
        assertFalse(a.verify(new bytes(1312), msg_, sig));
        assertFalse(a.verify(pk, msg_, new bytes(2420)));
        bytes memory other = new bytes(1952);
        other[1] = 0x09;
        assertFalse(a.verify(other, msg_, sig));
    }

    function test_zeroStore() public {
        vm.expectRevert(QidMLDSAAdapter.ZeroAddress.selector);
        new QidMLDSAAdapter(address(0));
    }
}
