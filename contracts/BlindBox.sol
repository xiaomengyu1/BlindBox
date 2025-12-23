// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE, eaddress, externalEaddress} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

/// @title BlindBox
/// @notice Each user owns a box secured by an encrypted EVM address that works as their secret key.
/// Messages are stored on-chain as ciphertext strings that can only be decrypted with that key.
contract BlindBox is ZamaEthereumConfig {
    struct Box {
        eaddress encryptedKey;
        uint256 createdAt;
        uint256 updatedAt;
        uint256 messageCount;
    }

    struct EncryptedMessage {
        string payload;
        uint256 createdAt;
    }

    mapping(address => Box) private _boxes;
    mapping(address => EncryptedMessage[]) private _messages;

    error BoxAlreadyExists();
    error BoxMissing();
    error MessageOutOfBounds();
    error EmptyPayload();

    event BoxCreated(address indexed owner, eaddress encryptedKey);
    event BoxKeyRotated(address indexed owner, eaddress encryptedKey);
    event MessageStored(address indexed owner, uint256 indexed index, string payload);

    /// @notice Creates a new box for the caller using an encrypted EVM address as the key.
    /// @param encryptedKey the encrypted address handle produced by the relayer
    /// @param inputProof the proof returned by the relayer encrypt call
    function createBox(externalEaddress encryptedKey, bytes calldata inputProof) external {
        if (_boxes[msg.sender].createdAt != 0) {
            revert BoxAlreadyExists();
        }

        eaddress validatedKey = FHE.fromExternal(encryptedKey, inputProof);

        _boxes[msg.sender] = Box({
            encryptedKey: validatedKey,
            createdAt: block.timestamp,
            updatedAt: block.timestamp,
            messageCount: 0
        });

        FHE.allow(_boxes[msg.sender].encryptedKey, msg.sender);
        FHE.allowThis(_boxes[msg.sender].encryptedKey);

        emit BoxCreated(msg.sender, _boxes[msg.sender].encryptedKey);
    }

    /// @notice Rotates the box key with a freshly encrypted address.
    /// @param encryptedKey the new encrypted address handle
    /// @param inputProof the proof returned by the relayer encrypt call
    function rotateBoxKey(externalEaddress encryptedKey, bytes calldata inputProof) external {
        Box storage box = _boxes[msg.sender];
        if (box.createdAt == 0) {
            revert BoxMissing();
        }

        eaddress validatedKey = FHE.fromExternal(encryptedKey, inputProof);
        box.encryptedKey = validatedKey;
        box.updatedAt = block.timestamp;

        FHE.allow(box.encryptedKey, msg.sender);
        FHE.allowThis(box.encryptedKey);

        emit BoxKeyRotated(msg.sender, box.encryptedKey);
    }

    /// @notice Stores an encrypted message string inside the caller's box.
    /// @param payload ciphertext encoded as a string (iv and cipher are concatenated client-side)
    function storeEncryptedMessage(string calldata payload) external {
        Box storage box = _boxes[msg.sender];
        if (box.createdAt == 0) {
            revert BoxMissing();
        }
        if (bytes(payload).length == 0) {
            revert EmptyPayload();
        }

        _messages[msg.sender].push(EncryptedMessage({payload: payload, createdAt: block.timestamp}));
        box.messageCount = _messages[msg.sender].length;

        emit MessageStored(msg.sender, box.messageCount - 1, payload);
    }

    /// @notice Returns whether a box exists for the given owner.
    function hasBox(address owner) external view returns (bool) {
        return _boxes[owner].createdAt != 0;
    }

    /// @notice Gets box metadata and the encrypted key for the provided owner.
    function getBox(address owner)
        external
        view
        returns (eaddress encryptedKey, uint256 createdAt, uint256 updatedAt, uint256 messageCount)
    {
        Box storage box = _boxes[owner];
        if (box.createdAt == 0) {
            revert BoxMissing();
        }
        return (box.encryptedKey, box.createdAt, box.updatedAt, box.messageCount);
    }

    /// @notice Returns every encrypted message stored in the owner's box.
    function getMessages(address owner) external view returns (EncryptedMessage[] memory) {
        if (_boxes[owner].createdAt == 0) {
            revert BoxMissing();
        }
        return _messages[owner];
    }

    /// @notice Fetches a single encrypted message by index.
    function getMessage(address owner, uint256 index) external view returns (EncryptedMessage memory) {
        if (_boxes[owner].createdAt == 0) {
            revert BoxMissing();
        }
        if (index >= _messages[owner].length) {
            revert MessageOutOfBounds();
        }
        return _messages[owner][index];
    }
}
