// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Test} from "forge-std/Test.sol";
import {Base, ITestToken} from "./Base.t.sol";
import {OnceRegistry} from "../src/OnceRegistry.sol";
import {OnceFinance} from "../src/OnceFinance.sol";
import {OnceSettlement} from "../src/OnceSettlement.sol";
import {State, Document, Shipment, Claim} from "../src/interfaces/IOnce.sol";
import {MockPQVerifier} from "./mocks/MockPQVerifier.sol";

/// @dev Drives random protocol actions; every action is best-effort (failures are expected).
contract Handler is Test {
    bytes32 internal constant RWA_TYPEHASH = keccak256(
        "ReceiveWithAuthorization(address from,address to,uint256 value,uint256 validAfter,uint256 validBefore,bytes32 nonce)"
    );

    OnceRegistry public registry;
    OnceFinance public finance;
    OnceSettlement public settlement;
    ITestToken public token;
    MockPQVerifier public pq;
    uint256 public carrierKey;
    uint256 public importerKey;
    address public importer;
    address public exporter;
    bytes32 public carrierId;
    bytes32 public expId;
    bytes public carrierPk;
    address[] public lenders;

    bytes32[] public ids;
    mapping(bytes32 => uint256) public claimOpens;
    mapping(bytes32 => bool) public everSettled;
    uint256 public blTransferSuccesses;
    mapping(bytes4 => uint256) public successes;
    uint256 internal attempt;

    struct Cfg {
        OnceRegistry registry;
        OnceFinance finance;
        OnceSettlement settlement;
        ITestToken token;
        MockPQVerifier pq;
        uint256 carrierKey;
        uint256 importerKey;
        address exporter;
        bytes32 carrierId;
        bytes32 expId;
        bytes carrierPk;
        address[] lenders;
    }

    constructor(Cfg memory c) {
        (registry, finance, settlement, token, pq) = (c.registry, c.finance, c.settlement, c.token, c.pq);
        (carrierKey, importerKey, exporter) = (c.carrierKey, c.importerKey, c.exporter);
        (carrierId, expId, carrierPk) = (c.carrierId, c.expId, c.carrierPk);
        importer = vm.addr(c.importerKey);
        lenders = c.lenders;
    }

    function idsLength() external view returns (uint256) {
        return ids.length;
    }

    function _pick(uint256 seed) internal view returns (bytes32) {
        return ids[seed % ids.length];
    }

    function register(uint256 amountSeed) external {
        if (ids.length >= 8) return;
        string memory bl = string(abi.encodePacked("INV", bytes1(uint8(0x41 + ids.length))));
        Document memory d = Document({
            carrierId: carrierId,
            blNumber: bl,
            documentHash: keccak256(bytes(bl)),
            exporterIdentity: expId,
            importer: importer,
            amount: bound(amountSeed, 10_000, 2_000_000),
            verifyDeadline: uint64(block.timestamp + 2 days),
            version: 1,
            sigDeadline: uint64(block.timestamp + 1 hours)
        });
        bytes32 digest = registry.documentDigest(d);
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(carrierKey, digest);
        bytes memory pqSig = abi.encodePacked(pq.sign(carrierPk, abi.encodePacked(digest)));
        ids.push(registry.registerDocument(d, abi.encodePacked(r, s, v), carrierPk, pqSig, bytes32(0)));
    }

    function openClaim(uint256 seed, uint256 tSeed, uint8 maxC) external {
        if (ids.length == 0) return;
        bytes32 id = _pick(seed);
        uint256 amount = registry.getShipment(id).amount;
        uint256 target = bound(tSeed, 2, amount / 2);
        vm.prank(exporter);
        try finance.openClaim(id, target, target + target / 20 + 1, uint64(block.timestamp + 1 hours), uint8(bound(maxC, 1, 4))) {
            claimOpens[id]++;
            successes[this.openClaim.selector]++;
        } catch {}
    }

    function contribute(uint256 seed, uint256 lSeed, uint256 amt) external {
        if (ids.length == 0) return;
        bytes32 id = _pick(seed);
        Claim memory c = finance.claimOf(id);
        if (!c.exists || c.raised >= c.target) return;
        address l = lenders[lSeed % lenders.length];
        amt = bound(amt, 1, c.target - c.raised);
        vm.startPrank(l);
        token.approve(address(finance), amt);
        try finance.contribute(id, amt) {
            successes[this.contribute.selector]++;
        } catch {}
        vm.stopPrank();
    }

    function withdrawExpired(uint256 seed, uint256 lSeed) external {
        if (ids.length == 0) return;
        vm.prank(lenders[lSeed % lenders.length]);
        try finance.withdrawExpired(_pick(seed)) {
            successes[this.withdrawExpired.selector]++;
        } catch {}
    }

    function _auth(bytes32 id) internal returns (bytes32 att, uint256 vb, uint8 v, bytes32 r, bytes32 s) {
        Shipment memory sh = registry.getShipment(id);
        att = bytes32(++attempt);
        vb = block.timestamp + 1 hours;
        bytes32 nonce = settlement.authorizationNonce(id, sh.version, importer, sh.amount, att);
        bytes32 structHash = keccak256(abi.encode(RWA_TYPEHASH, importer, address(settlement), sh.amount, 0, vb, nonce));
        (v, r, s) = vm.sign(importerKey, keccak256(abi.encodePacked("\x19\x01", token.DOMAIN_SEPARATOR(), structHash)));
    }

    function deposit(uint256 seed) external {
        if (ids.length == 0) return;
        bytes32 id = _pick(seed);
        (bytes32 att, uint256 vb, uint8 v, bytes32 r, bytes32 s) = _auth(id);
        try settlement.deposit(id, att, 0, vb, v, r, s) {
            successes[this.deposit.selector]++;
        } catch {}
    }

    function deliver(uint256 seed) external {
        if (ids.length == 0) return;
        bytes32 id = _pick(seed);
        uint64 dl = uint64(block.timestamp + 1 hours);
        (uint8 v, bytes32 r, bytes32 s) =
            vm.sign(carrierKey, settlement.deliveryDigest(id, registry.getShipment(id).version, dl));
        try settlement.confirmDelivery(id, dl, abi.encodePacked(r, s, v)) {
            successes[this.deliver.selector]++;
        } catch {}
    }

    function settle(uint256 seed) external {
        if (ids.length == 0) return;
        bytes32 id = _pick(seed);
        (bytes32 att, uint256 vb, uint8 v, bytes32 r, bytes32 s) = _auth(id);
        try settlement.settle(id, att, 0, vb, v, r, s) {
            everSettled[id] = true;
            successes[this.settle.selector]++;
        } catch {}
    }

    function release(uint256 seed) external {
        if (ids.length == 0) return;
        bytes32 id = _pick(seed);
        try settlement.release(id) {
            everSettled[id] = true;
            successes[this.release.selector]++;
        } catch {}
    }

    function refund(uint256 seed) external {
        if (ids.length == 0) return;
        try settlement.refund(_pick(seed), 0, "", "") {
            successes[this.refund.selector]++;
        } catch {}
    }

    function warp(uint256 secs) external {
        vm.warp(block.timestamp + bound(secs, 1, 1 days));
    }

    function tryTransferBL(uint256 seed, uint256 lSeed) external {
        if (ids.length == 0) return;
        bytes32 id = _pick(seed);
        address holder = registry.controllerOf(id);
        vm.prank(holder);
        try registry.transferFrom(holder, lenders[lSeed % lenders.length], uint256(id)) {
            blTransferSuccesses++;
        } catch {}
    }
}

contract InvariantTest is Base {
    Handler internal handler;
    address[] internal holders;
    uint256 internal supply;

    function setUp() public override {
        super.setUp();
        address[] memory ls = new address[](3);
        (ls[0], ls[1], ls[2]) = (lenderA, lenderB, lenderC);
        handler = new Handler(
            Handler.Cfg({
                registry: registry,
                finance: finance,
                settlement: settlement,
                token: token,
                pq: MockPQVerifier(address(pqv)),
                carrierKey: carrierKey,
                importerKey: importerKey,
                exporter: exporter,
                carrierId: CARRIER_ID,
                expId: EXP_ID,
                carrierPk: carrierPk,
                lenders: ls
            })
        );
        holders = [importer, lenderA, lenderB, lenderC, exporter, feeReserve, address(finance), address(settlement)];
        supply = token.totalSupply();
        targetContract(address(handler));
    }

    /// @dev Sanity: every handler action can actually succeed (so the invariants are not vacuous).
    function test_handlerReachesEveryState() public {
        // A: financed → delivered → settled
        handler.register(1_000_000);
        handler.openClaim(0, 100_000, 3);
        handler.contribute(0, 0, type(uint256).max);
        handler.deliver(0);
        handler.settle(0);
        // B: deposit → delivered → release
        handler.register(500_000);
        handler.deposit(1);
        handler.deliver(1);
        handler.release(1);
        // C: claim expires → withdraw; deposit → refund after verifyDeadline
        handler.register(300_000);
        handler.openClaim(2, 50_000, 2);
        handler.contribute(2, 1, 10_000);
        handler.deposit(2);
        handler.warp(1 days);
        handler.withdrawExpired(2, 1);
        handler.warp(1 days);
        handler.warp(1 days);
        handler.refund(2);
        bytes4[8] memory sels = [
            Handler.openClaim.selector,
            Handler.contribute.selector,
            Handler.deliver.selector,
            Handler.settle.selector,
            Handler.deposit.selector,
            Handler.release.selector,
            Handler.withdrawExpired.selector,
            Handler.refund.selector
        ];
        for (uint256 i; i < sels.length; ++i) assertGt(handler.successes(sels[i]), 0);
        assertEq(uint8(registry.stateOf(handler.ids(0))), uint8(State.Settled));
        assertEq(uint8(registry.stateOf(handler.ids(1))), uint8(State.Settled));
        assertEq(uint8(registry.stateOf(handler.ids(2))), uint8(State.Refunded));
        invariant_fundConservation();
        invariant_escrowAccounting();
        invariant_blControl();
    }

    /// @dev Fund conservation: no tUSD8 is created or lost; every unit sits with a known party.
    function invariant_fundConservation() public view {
        uint256 sum;
        for (uint256 i; i < holders.length; ++i) sum += token.balanceOf(holders[i]);
        assertEq(sum, supply);
        assertEq(token.totalSupply(), supply);
    }

    /// @dev Finance holds exactly the unpaid-out contributions; settlement holds exactly the escrow.
    function invariant_escrowAccounting() public view {
        uint256 expectFinance;
        uint256 expectSettlement;
        for (uint256 k; k < handler.idsLength(); ++k) {
            bytes32 id = handler.ids(k);
            State st = registry.stateOf(id);
            expectSettlement += settlement.escrowOf(id);
            if (st == State.FinancingOpen || st == State.FinancingExpired || st == State.Refunded) {
                (address[] memory ls, uint256[] memory amts) = finance.contributionsOf(id);
                for (uint256 i; i < ls.length; ++i) {
                    if (!finance.hasWithdrawn(id, ls[i])) expectFinance += amts[i];
                }
            }
        }
        assertEq(token.balanceOf(address(finance)), expectFinance);
        assertEq(token.balanceOf(address(settlement)), expectSettlement);
    }

    /// @dev At most one claim per shipment, ever.
    function invariant_oneClaimPerShipment() public view {
        for (uint256 k; k < handler.idsLength(); ++k) {
            assertLe(handler.claimOpens(handler.ids(k)), 1);
        }
    }

    /// @dev BL control never moves outside settlement; it reaches the importer only on settlement.
    function invariant_blControl() public view {
        assertEq(handler.blTransferSuccesses(), 0);
        for (uint256 k; k < handler.idsLength(); ++k) {
            bytes32 id = handler.ids(k);
            address ctl = registry.controllerOf(id);
            if (registry.stateOf(id) == State.Settled) assertEq(ctl, importer);
            else assertEq(ctl, exporter);
        }
    }

    /// @dev Settled is terminal.
    function invariant_settledIsTerminal() public view {
        for (uint256 k; k < handler.idsLength(); ++k) {
            bytes32 id = handler.ids(k);
            if (handler.everSettled(id)) assertEq(uint8(registry.stateOf(id)), uint8(State.Settled));
        }
    }
}
