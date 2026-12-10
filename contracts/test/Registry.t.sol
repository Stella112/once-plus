// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Base} from "./Base.t.sol";
import {OnceRegistry} from "../src/OnceRegistry.sol";
import {State, Document, Shipment, Carrier} from "../src/interfaces/IOnce.sol";

contract RegistryTest is Base {
    function test_constructor_zeroAddress() public {
        vm.expectRevert(OnceRegistry.ZeroAddress.selector);
        new OnceRegistry(address(0), address(identity), address(pqv));
    }

    function test_addCarrier_onlyAdmin_and_duplicates() public {
        vm.expectRevert(OnceRegistry.NotAdmin.selector);
        registry.addCarrier(keccak256("C2"), carrier, keccak256("pk"));
        vm.startPrank(admin);
        vm.expectRevert(OnceRegistry.CarrierExists.selector);
        registry.addCarrier(CARRIER_ID, carrier, keccak256("pk"));
        vm.expectRevert(OnceRegistry.ZeroAddress.selector);
        registry.addCarrier(keccak256("C2"), address(0), keccak256("pk"));
        vm.expectRevert(OnceRegistry.ZeroAddress.selector);
        registry.addCarrier(keccak256("C2"), carrier, bytes32(0));
        vm.stopPrank();
    }

    function test_setCarrierActive() public {
        vm.expectRevert(OnceRegistry.NotAdmin.selector);
        registry.setCarrierActive(CARRIER_ID, false);
        vm.startPrank(admin);
        vm.expectRevert(OnceRegistry.UnknownCarrier.selector);
        registry.setCarrierActive(keccak256("nope"), false);
        vm.expectEmit(true, false, false, true);
        emit OnceRegistry.CarrierActiveSet(CARRIER_ID, false);
        registry.setCarrierActive(CARRIER_ID, false);
        vm.stopPrank();
        Carrier memory c = registry.getCarrier(CARRIER_ID);
        assertFalse(c.active);
        Document memory d = _doc(BL, AMOUNT, 1);
        (bytes memory e, bytes memory p) = _signDoc(d);
        vm.expectRevert(OnceRegistry.CarrierInactive.selector);
        registry.registerDocument(d, e, carrierPk, p, bytes32(0));
    }

    function test_setModules_once() public {
        vm.prank(stranger);
        vm.expectRevert(OnceRegistry.NotAdmin.selector);
        registry.setModules(address(1), address(2));
        vm.startPrank(admin);
        vm.expectRevert(OnceRegistry.ModulesAlreadySet.selector);
        registry.setModules(address(1), address(2));
        OnceRegistry fresh = new OnceRegistry(admin, address(identity), address(pqv));
        vm.expectRevert(OnceRegistry.ZeroAddress.selector);
        fresh.setModules(address(0), address(2));
        vm.stopPrank();
    }

    function test_shipmentId_and_blNormalisation() public view {
        bytes32 id = registry.shipmentIdOf(CARRIER_ID, BL);
        assertEq(id, keccak256(abi.encode(CARRIER_ID, keccak256(bytes(BL)))));
    }

    function test_badBlNumber() public {
        vm.expectRevert(OnceRegistry.BadBlNumber.selector);
        registry.shipmentIdOf(CARRIER_ID, "BL-4471");
        vm.expectRevert(OnceRegistry.BadBlNumber.selector);
        registry.shipmentIdOf(CARRIER_ID, "bl4471");
        vm.expectRevert(OnceRegistry.BadBlNumber.selector);
        registry.shipmentIdOf(CARRIER_ID, "");
        vm.expectRevert(OnceRegistry.BadBlNumber.selector);
        registry.shipmentIdOf(CARRIER_ID, "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"); // 65
    }

    /// @dev Independent EIP-712 computation — the SDK must reproduce exactly this.
    function test_documentDigest_matchesIndependentHash() public view {
        Document memory d = _doc(BL, AMOUNT, 1);
        bytes32 typeHash = keccak256(
            "Document(bytes32 carrierId,string blNumber,bytes32 documentHash,bytes32 exporterIdentity,address importer,uint256 amount,uint64 verifyDeadline,uint32 version,uint64 sigDeadline)"
        );
        bytes32 domain = keccak256(
            abi.encode(
                keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"),
                keccak256("ONCE Registry"),
                keccak256("1"),
                block.chainid,
                address(registry)
            )
        );
        assertEq(registry.domainSeparator(), domain);
        bytes32 structHash = keccak256(
            abi.encode(
                typeHash,
                d.carrierId,
                keccak256(bytes(d.blNumber)),
                d.documentHash,
                d.exporterIdentity,
                d.importer,
                d.amount,
                d.verifyDeadline,
                d.version,
                d.sigDeadline
            )
        );
        assertEq(registry.documentDigest(d), keccak256(abi.encodePacked("\x19\x01", domain, structHash)));
    }

    function test_register_success() public {
        Document memory d = _doc(BL, AMOUNT, 1);
        bytes32 expectedId = registry.shipmentIdOf(CARRIER_ID, BL);
        vm.expectEmit(true, true, true, true);
        emit OnceRegistry.DocumentRegistered(
            expectedId, CARRIER_ID, EXP_ID, importer, AMOUNT, 1, d.documentHash, keccak256("ciphertext"), exporter
        );
        bytes32 id = _register(d);
        assertEq(id, expectedId);
        Shipment memory s = registry.getShipment(id);
        assertEq(uint8(s.state), uint8(State.Registered));
        assertEq(s.amount, AMOUNT);
        assertEq(s.importer, importer);
        assertEq(s.ciphertextHash, keccak256("ciphertext"));
        assertEq(registry.controllerOf(id), exporter);
        assertEq(registry.ownerOf(uint256(id)), exporter);
        assertEq(uint8(registry.stateOf(id)), uint8(State.Registered));
    }

    function test_register_reverts() public {
        Document memory d = _doc(BL, AMOUNT, 1);
        (bytes memory e, bytes memory p) = _signDoc(d);

        // unknown carrier
        Document memory dc = _doc(BL, AMOUNT, 1);
        dc.carrierId = keccak256("ghost");
        vm.expectRevert(OnceRegistry.UnknownCarrier.selector);
        registry.registerDocument(dc, e, carrierPk, p, bytes32(0));

        // bad document fields
        Document memory bad = _doc(BL, 0, 1);
        vm.expectRevert(OnceRegistry.BadDocument.selector);
        registry.registerDocument(bad, e, carrierPk, p, bytes32(0));
        bad = _doc(BL, AMOUNT, 1);
        bad.importer = address(0);
        vm.expectRevert(OnceRegistry.BadDocument.selector);
        registry.registerDocument(bad, e, carrierPk, p, bytes32(0));
        bad = _doc(BL, AMOUNT, 1);
        bad.verifyDeadline = uint64(block.timestamp);
        vm.expectRevert(OnceRegistry.BadDocument.selector);
        registry.registerDocument(bad, e, carrierPk, p, bytes32(0));

        // malformed ECDSA signature
        vm.expectRevert(OnceRegistry.BadEcdsaSignature.selector);
        registry.registerDocument(d, hex"1234", carrierPk, p, bytes32(0));

        // bad PQ signature
        vm.expectRevert(OnceRegistry.BadPqSignature.selector);
        registry.registerDocument(d, e, carrierPk, hex"00", bytes32(0));

        // expired signature
        vm.warp(d.sigDeadline + 1);
        vm.expectRevert(OnceRegistry.SignatureExpired.selector);
        registry.registerDocument(d, e, carrierPk, p, bytes32(0));
    }

    function test_amend_success() public {
        bytes32 id = _registerDemo();
        Document memory d2 = _doc(BL, AMOUNT, 2);
        d2.documentHash = keccak256("vessel changed");
        (bytes memory e, bytes memory p) = _signDoc(d2);
        vm.expectEmit(true, false, false, true);
        emit OnceRegistry.DocumentAmended(id, 2, d2.documentHash, keccak256("ct2"));
        registry.amendDocument(d2, e, carrierPk, p, keccak256("ct2"));
        Shipment memory s = registry.getShipment(id);
        assertEq(s.version, 2);
        assertEq(s.documentHash, keccak256("vessel changed"));

        // also allowed while FinancingOpen
        _openClaim(id);
        Document memory d3 = _doc(BL, AMOUNT, 3);
        (e, p) = _signDoc(d3);
        registry.amendDocument(d3, e, carrierPk, p, bytes32(0));
        assertEq(registry.getShipment(id).version, 3);
    }

    function test_amend_reverts() public {
        Document memory d1 = _doc(BL, AMOUNT, 1);
        (bytes memory e, bytes memory p) = _signDoc(d1);
        vm.expectRevert(OnceRegistry.UnknownShipment.selector);
        registry.amendDocument(d1, e, carrierPk, p, bytes32(0));

        bytes32 id = _register(d1);
        vm.expectRevert(OnceRegistry.BadVersion.selector);
        registry.amendDocument(d1, e, carrierPk, p, bytes32(0));

        Document memory d2 = _doc(BL, AMOUNT + 1, 2);
        (e, p) = _signDoc(d2);
        vm.expectRevert(OnceRegistry.BadAmendment.selector);
        registry.amendDocument(d2, e, carrierPk, p, bytes32(0));

        d2 = _doc(BL, AMOUNT, 2);
        d2.verifyDeadline = uint64(block.timestamp);
        (e, p) = _signDoc(d2);
        vm.expectRevert(OnceRegistry.BadDocument.selector);
        registry.amendDocument(d2, e, carrierPk, p, bytes32(0));

        // not amendable once financed
        _openClaim(id);
        _fund(id);
        d2 = _doc(BL, AMOUNT, 2);
        (e, p) = _signDoc(d2);
        vm.expectRevert(abi.encodeWithSelector(OnceRegistry.BadState.selector, State.Financed));
        registry.amendDocument(d2, e, carrierPk, p, bytes32(0));
    }

    function test_setState_access_and_edges() public {
        bytes32 id = _registerDemo();
        vm.expectRevert(OnceRegistry.NotModule.selector);
        registry.setState(id, State.Settled);
        vm.prank(address(finance));
        vm.expectRevert(abi.encodeWithSelector(OnceRegistry.BadTransition.selector, State.Registered, State.Settled));
        registry.setState(id, State.Settled);
        vm.prank(address(settlement));
        vm.expectRevert(abi.encodeWithSelector(OnceRegistry.BadTransition.selector, State.Registered, State.FinancingOpen));
        registry.setState(id, State.FinancingOpen);
        vm.expectRevert(OnceRegistry.NotModule.selector);
        registry.transferControl(id, importer);
    }

    function test_control_locked_for_everyone_but_settlement() public {
        bytes32 id = _registerDemo();
        vm.prank(exporter);
        vm.expectRevert(OnceRegistry.ControlLocked.selector);
        registry.transferFrom(exporter, stranger, uint256(id));
    }
}
