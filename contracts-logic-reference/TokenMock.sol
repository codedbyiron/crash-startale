// SPDX-License-Identifier: MIT
// Compatible with OpenZeppelin Contracts ^5.6.0
// @dev v0.1 beta
pragma solidity ^0.8.27;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC20Burnable} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Burnable.sol";
import {ERC20Permit} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Permit.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

contract TokenMock is ERC20, ERC20Burnable, ERC20Permit, Ownable {

    uint256 public constant MAX_SUPPLY = 100_000_000 * 10 ** 18;

    constructor(address recipient)
        ERC20("TokenMock", "TKN")
        ERC20Permit("TokenMock")
        Ownable(msg.sender)
    {
        _mint(recipient, 1_000_000 * 10 ** decimals());
    }

    /// @notice Mint new tokens. Total supply can never exceed 100 million.
    function mint(address to, uint256 amount) external onlyOwner {
        require(totalSupply() + amount <= MAX_SUPPLY, "TokenMock: exceeds max supply");
        _mint(to, amount);
    }
}
