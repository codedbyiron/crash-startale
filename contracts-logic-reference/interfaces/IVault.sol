// SPDX-License-Identifier: MIT
// @dev v0.1 beta
pragma solidity ^0.8.28;

/// @notice Interface for the Vault fixed-price swap contract.
///
/// Rates are expressed as base-token wei per payment-token wei (smallest units).
///
/// Example — USDC has 6 decimals, base token has 18:
///   1 USDC = 10 BASE  →  buyRate[USDC]  = 10e18 / 1e6  = 10_000_000_000_000  (10e12)
///   spread of 1 BASE  →  sellRate[USDC] = 11e18 / 1e6  = 11_000_000_000_000  (11e12)
///   (spread = 0)      →  sellRate[USDC] == buyRate[USDC]
interface IVault {
    // ──────────────────── Events ────────────────────

    event BaseBought(
        address indexed buyer,
        address indexed token,
        uint256 tokenAmount,
        uint256 baseAmount
    );
    event BaseSold(
        address indexed seller,
        address indexed token,
        uint256 baseAmount,
        uint256 tokenAmount
    );
    event RateSet(address indexed token, uint256 buyRate, uint256 sellRate);
    event TokenRemoved(address indexed token);
    event BaseDeposited(address indexed from, uint256 amount);
    event BaseWithdrawn(address indexed to, uint256 amount);
    event TokenWithdrawn(address indexed token, uint256 amount, address indexed to);

    // ──────────────────── Errors ────────────────────

    error TokenNotAccepted();
    error ZeroAmount();
    error RateNotSet();
    error InsufficientBaseReserve(uint256 available, uint256 required);
    error InsufficientTokenReserve(uint256 available, uint256 required);
    error InvalidRate();

    // ──────────────────── Views ────────────────────

    function baseToken() external view returns (address);

    /// @notice Base-token wei received per 1 payment-token wei when buying.
    function buyRate(address token) external view returns (uint256);

    /// @notice Base-token wei required per 1 payment-token wei when selling back.
    function sellRate(address token) external view returns (uint256);

    function acceptedTokens(address token) external view returns (bool);

    /// @notice Preview: how much base token you get for `tokenAmount` of `token`.
    function previewBuy(address token, uint256 tokenAmount) external view returns (uint256 baseAmount);

    /// @notice Preview: how much `token` you get for `baseAmount` of base token.
    function previewSell(address token, uint256 baseAmount) external view returns (uint256 tokenAmount);

    // ──────────────────── User actions ────────────────────

    /// @notice Pay `tokenAmount` of `token`, receive base token.
    ///         Caller must pre-approve this contract for `tokenAmount`.
    function buyBase(address token, uint256 tokenAmount) external returns (uint256 baseAmount);

    /// @notice Pay `baseAmount` of base token, receive `token`.
    ///         Caller must pre-approve this contract for `baseAmount`.
    function sellBase(address token, uint256 baseAmount) external returns (uint256 tokenAmount);

    // ──────────────────── Admin ────────────────────

    /// @notice Set buy/sell rates for a token. Automatically marks it as accepted.
    ///         Both rates must be > 0. Set sellRate == buyRate for zero spread.
    function setRate(address token, uint256 _buyRate, uint256 _sellRate) external;

    /// @notice Remove a token from accepted list (rates remain stored but inactive).
    function removeToken(address token) external;

    /// @notice Owner deposits base token into the vault to fund buy-side liquidity.
    function depositBase(uint256 amount) external;

    /// @notice Owner withdraws base token from the vault.
    function withdrawBase(uint256 amount) external;

    /// @notice Owner withdraws any accumulated payment tokens from the vault.
    function withdrawToken(address token, uint256 amount) external;
}
