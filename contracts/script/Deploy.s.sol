// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Script, console} from "forge-std/Script.sol";
import {EthActMLDSA65Adapter} from "../src/adapters/EthActMLDSA65Adapter.sol";
import {PaymentIdentity} from "../src/PaymentIdentity.sol";
import {OnceRegistry} from "../src/OnceRegistry.sol";
import {OnceFinance} from "../src/OnceFinance.sol";
import {OnceSettlement} from "../src/OnceSettlement.sol";
import {OnceMetered} from "../src/OnceMetered.sol";
import {OncePurchases} from "../src/OncePurchases.sol";
import {OnceMilestones} from "../src/OnceMilestones.sol";

/// @notice Deploys ONCE to Aevum: adapter → identity → registry → finance → settlement, wires modules,
///         registers the demo carrier and the exporter's payment identity.
/// Keys and ML-DSA public-key hashes come from the environment (see tools/deploy/deploy.ts).
contract Deploy is Script {
    address internal constant TUSD8 = 0x456569838f1d43009A91ebA4263147Afd7233483;
    address internal constant MLDSA_VERIFIER = 0x3066c6fff86d50FcEC743A6CD9f363e710919919;
    bytes32 public constant CARRIER_ID = keccak256("ONCE-DEMO-CARRIER");
    bytes32 public constant EXPORTER_ID = keccak256("ONCE-DEMO-EXPORTER");
    uint64 internal constant REROUTE_DELAY = 60;
    uint256 internal constant FEE_BPS = 100;

    EthActMLDSA65Adapter internal adapter;
    PaymentIdentity internal identity;
    OnceRegistry internal registry;
    OnceFinance internal finance;
    OnceSettlement internal settlement;

    function run() external {
        uint256 deployerPk = vm.envUint("DEPLOYER_PK");
        address deployer = vm.addr(deployerPk);
        vm.startBroadcast(deployerPk);
        adapter = new EthActMLDSA65Adapter(MLDSA_VERIFIER);
        identity = new PaymentIdentity(address(adapter), REROUTE_DELAY);
        registry = new OnceRegistry(deployer, address(identity), address(adapter));
        finance = new OnceFinance(address(registry), address(identity), TUSD8);
        // fee reserve and arbiter = deployer (demo; see ADR-010)
        settlement = new OnceSettlement(
            address(registry), address(finance), address(identity), TUSD8, deployer, FEE_BPS, deployer, address(adapter),
            vm.envBytes32("VERIFIER_MLDSA_PK_HASH")
        );
        registry.setModules(address(finance), address(settlement));
        // recipes 3-5 on the same identity, token and fee reserve
        new OnceMetered(TUSD8, address(identity), address(adapter), deployer, FEE_BPS);
        new OncePurchases(TUSD8, address(identity), deployer, FEE_BPS);
        new OnceMilestones(TUSD8, address(identity), address(adapter), deployer, FEE_BPS);
        registry.addCarrier(CARRIER_ID, vm.addr(vm.envUint("CARRIER_PK")), vm.envBytes32("CARRIER_MLDSA_PK_HASH"));
        vm.stopBroadcast();

        uint256 exporterPk = vm.envUint("EXPORTER_PK");
        vm.startBroadcast(exporterPk);
        identity.register(
            EXPORTER_ID, vm.addr(exporterPk), vm.envBytes32("RECOVERY_MLDSA_PK_HASH"), vm.addr(vm.envUint("ROUTE_APPROVER_PK"))
        );
        vm.stopBroadcast();

        console.log("adapter", address(adapter));
        console.log("identity", address(identity));
        console.log("registry", address(registry));
        console.log("finance", address(finance));
        console.log("settlement", address(settlement));
    }
}
