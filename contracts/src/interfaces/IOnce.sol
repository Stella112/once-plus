// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

/// @notice Lifecycle states of a shipment (see OnceRegistry for the allowed edges).
enum State {
    None,
    Registered,
    FinancingOpen,
    Financed,
    Delivered,
    Settled,
    FinancingExpired,
    Refunded,
    Disputed,
    Defaulted
}

/// @notice Carrier-signed bill-of-lading document (EIP-712 typed data `Document`).
struct Document {
    bytes32 carrierId;
    string blNumber;
    bytes32 documentHash;
    bytes32 exporterIdentity;
    address importer;
    uint256 amount;
    uint64 verifyDeadline;
    uint32 version;
    uint64 sigDeadline;
}

/// @notice Stored shipment record.
struct Shipment {
    State state;
    uint32 version;
    uint64 verifyDeadline;
    address importer;
    bytes32 carrierId;
    bytes32 exporterIdentity;
    bytes32 documentHash;
    bytes32 ciphertextHash;
    uint256 amount;
}

/// @notice Registered carrier.
struct Carrier {
    address ecdsaSigner;
    bool active;
    bool exists;
    bytes32 mldsaPkHash;
}

/// @notice A financing claim (one per shipment, ever).
struct Claim {
    uint256 target;
    uint256 repayment;
    uint256 raised;
    uint64 expiry;
    uint8 maxContributors;
    bool exists;
    bool funded;
}

interface IOnceRegistry {
    function getShipment(bytes32 shipmentId) external view returns (Shipment memory);
    function stateOf(bytes32 shipmentId) external view returns (State);
    function getCarrier(bytes32 carrierId) external view returns (Carrier memory);
    function setState(bytes32 shipmentId, State to) external;
    function transferControl(bytes32 shipmentId, address to) external;
    function controllerOf(bytes32 shipmentId) external view returns (address);
    function settlement() external view returns (address);
}

interface IPaymentIdentity {
    function payoutOf(bytes32 id) external view returns (address);
    function isFrozen(bytes32 id) external view returns (bool);
}

interface IOnceFinance {
    function claimOf(bytes32 shipmentId) external view returns (Claim memory);
    function contributionsOf(bytes32 shipmentId)
        external
        view
        returns (address[] memory lenders, uint256[] memory amounts);
    function contributionOf(bytes32 shipmentId, address lender) external view returns (uint256);
}

interface IOnceSettlement {
    function feeBps() external view returns (uint256);
}

/// @notice EIP-3009 subset implemented by tUSD8 (Circle FiatTokenV2).
interface IERC3009 {
    function receiveWithAuthorization(
        address from,
        address to,
        uint256 value,
        uint256 validAfter,
        uint256 validBefore,
        bytes32 nonce,
        uint8 v,
        bytes32 r,
        bytes32 s
    ) external;
}
