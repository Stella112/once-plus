// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Test} from "forge-std/Test.sol";
import {EthActMLDSA65Adapter} from "../src/adapters/EthActMLDSA65Adapter.sol";
import {MockRawVerifier} from "./mocks/MockRawVerifier.sol";

contract AdapterTest is Test {
    MockRawVerifier raw;
    EthActMLDSA65Adapter adapter;
    bytes pk = new bytes(1952);
    bytes sig = new bytes(3309);
    bytes msg32 = abi.encodePacked(keccak256("digest"));

    function setUp() public {
        raw = new MockRawVerifier();
        adapter = new EthActMLDSA65Adapter(address(raw));
        pk[0] = 0x11;
        sig[0] = 0x22;
    }

    function test_constructor_zero() public {
        vm.expectRevert(EthActMLDSA65Adapter.ZeroAddress.selector);
        new EthActMLDSA65Adapter(address(0));
    }

    function test_calls_with_pk_sig_msg_packed() public {
        raw.expect(abi.encodePacked(pk, sig, msg32));
        assertTrue(adapter.verify(pk, msg32, sig));
        // different message → raw verifier returns 0
        assertFalse(adapter.verify(pk, abi.encodePacked(keccak256("other")), sig));
    }

    function test_wrong_lengths_return_false() public view {
        assertFalse(adapter.verify(new bytes(1951), msg32, sig));
        assertFalse(adapter.verify(pk, msg32, new bytes(3308)));
    }

    function test_revert_and_short_return_are_false() public {
        raw.expect(abi.encodePacked(pk, sig, msg32));
        raw.setMode(MockRawVerifier.Mode.Revert);
        assertFalse(adapter.verify(pk, msg32, sig));
        raw.setMode(MockRawVerifier.Mode.ShortReturn);
        assertFalse(adapter.verify(pk, msg32, sig));
    }
}
