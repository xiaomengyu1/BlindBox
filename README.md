# BlindBox

BlindBox is a privacy-first message vault where each user owns an on-chain “box” secured by a fully homomorphic
encrypted (FHE) EVM address. Messages are encrypted client-side and stored as ciphertext on-chain, while the key
that unlocks them is protected by Zama’s FHEVM and only decrypted through the relayer on user demand.

## What Problem It Solves

Public blockchains are transparent by design, which makes them a poor fit for storing sensitive text. BlindBox
solves this by letting users:

- Store encrypted messages on-chain without revealing plaintext.
- Keep encryption keys off-chain and under user control.
- Prove ownership of the box without exposing the key itself.
- Preserve auditability (timestamps, counts) while protecting content.

## High-Level Advantages

- **End-to-end privacy**: plaintext never touches the chain.
- **User-owned secrets**: keys are generated and used in the browser only.
- **FHE-protected key storage**: the secret key is stored as an encrypted `eaddress` and can be decrypted only via
  the relayer flow.
- **Chain-native metadata**: timestamps and message counts remain verifiable on-chain.
- **Straightforward mental model**: one box per address, one encrypted key per box.

## How It Works (End-to-End)

1. **Create a box**
   - The frontend generates a random EVM address (the secret key).
   - The key is encrypted with Zama’s FHE SDK (as an `externalEaddress`).
   - The encrypted key is stored in the `BlindBox` contract.

2. **Store a message**
   - The plaintext message is encrypted locally with AES-256-GCM.
   - The encryption key is derived from the lowercase secret address using SHA-256.
   - The ciphertext is stored as a string `ivBase64:cipherBase64`.

3. **Decrypt a message**
   - The user asks the relayer to decrypt the encrypted key by signing an EIP-712 payload.
   - The decrypted address key is used locally to decrypt any stored ciphertext.
   - No plaintext is sent on-chain or stored in the contract.

## Core Architecture

- **Smart contract** (`contracts/BlindBox.sol`)
  - Stores the encrypted key (`eaddress`) and encrypted messages.
  - Exposes read-only methods that do not rely on `msg.sender` for address inputs.
- **Zama relayer + FHEVM**
  - Encrypts the address key when creating/rotating a box.
  - Decrypts the stored key after verifying the user’s signed request.
- **Frontend (React + Vite)**
  - Generates keys, encrypts/decrypts messages, and drives the relayer flow.
  - Uses ethers for writes and viem (via wagmi) for reads.

## Smart Contract Interface

Key functions and behavior:

- `createBox(externalEaddress encryptedKey, bytes inputProof)`
  - Creates a new box for the caller with an encrypted key.
- `rotateBoxKey(externalEaddress encryptedKey, bytes inputProof)`
  - Replaces the encrypted key without deleting messages.
- `storeEncryptedMessage(string payload)`
  - Stores ciphertext for the caller.
- `hasBox(address owner)`
  - Returns whether a box exists for a given owner.
- `getBox(address owner)`
  - Returns encrypted key + metadata.
- `getMessages(address owner)` / `getMessage(address owner, uint256 index)`
  - Returns ciphertext strings and timestamps.

Events:

- `BoxCreated(owner, encryptedKey)`
- `BoxKeyRotated(owner, encryptedKey)`
- `MessageStored(owner, index, payload)`

Errors:

- `BoxAlreadyExists`, `BoxMissing`, `MessageOutOfBounds`, `EmptyPayload`

## Frontend Capabilities

- Wallet connection (RainbowKit + wagmi).
- Create box and rotate key with encrypted address input.
- Decrypt stored key via Zama relayer.
- Encrypt and store messages using AES-256-GCM.
- Decrypt message payloads locally once the key is available.
- No localStorage usage; decrypted keys live only in memory.

## Cryptography Details

- **Key generation**: random EVM address created locally.
- **Key storage**: encrypted `eaddress` stored on-chain, permissions set with `FHE.allow`.
- **Message encryption**: AES-256-GCM with key derived from `SHA-256(lowercase(address))`.
- **Payload format**: `base64(iv):base64(ciphertext)`.

## Tech Stack

- **Contracts**: Solidity 0.8.27, FHEVM (`@fhevm/solidity`), Hardhat, hardhat-deploy
- **Frontend**: React 19, Vite, RainbowKit, wagmi, viem, ethers v6
- **Cryptography**: Web Crypto (AES-256-GCM, SHA-256)
- **Testing**: Hardhat + FHEVM mock

## Project Structure

```
BlindBox/
├── contracts/               # Smart contract source
├── deploy/                  # Deployment scripts
├── deployments/sepolia/     # Deployed contract artifacts and ABI
├── tasks/                   # Hardhat tasks for CLI usage
├── test/                    # Contract tests
├── src/                     # Frontend (React + Vite)
└── hardhat.config.ts        # Hardhat configuration
```

## Getting Started

### Prerequisites

- **Node.js**: 20+
- **npm**: 7+
- **Wallet**: funded Sepolia account for deployment and dapp usage

### Install Dependencies

```bash
npm install
```

Frontend dependencies:

```bash
cd src
npm install
```

### Compile & Test Contracts

```bash
npm run compile
npm run test
```

Notes:
- Tests run against the FHEVM mock and will skip on Sepolia.

### Local Chain (Optional)

```bash
npm run chain
```

Deploy locally:

```bash
npm run deploy:localhost
```

### Deploy to Sepolia

Create a `.env` file at the repo root with the following values:

```
INFURA_API_KEY=your_infura_key
PRIVATE_KEY=your_sepolia_private_key
ETHERSCAN_API_KEY=optional_for_verification
```

Then deploy:

```bash
npm run deploy:sepolia
```

Optional verification:

```bash
npm run verify:sepolia -- <DEPLOYED_CONTRACT_ADDRESS>
```

### Update Frontend Contract Config

After deploying, copy the deployed address and ABI from `deployments/sepolia/BlindBox.json` into
`src/src/config/contracts.ts`. The frontend is intentionally configured to consume a TypeScript ABI object
(no JSON imports).

### Run the Frontend

```bash
cd src
npm run dev
```

The frontend is configured for Sepolia only.

## Hardhat Tasks (CLI)

- `npx hardhat task:address --network sepolia`
- `npx hardhat task:create-box --network sepolia`
- `npx hardhat task:rotate-key --network sepolia`
- `npx hardhat task:store-message --network sepolia --message "Hello" --key 0x...`
- `npx hardhat task:get-box --network sepolia`
- `npx hardhat task:list-messages --network sepolia`

These tasks generate and encrypt keys via the FHEVM SDK and store ciphertext on-chain.

## Security and Privacy Notes

- The chain stores encrypted keys and encrypted payloads only, but metadata such as timestamps and message counts
  remain visible.
- If you rotate the key, existing messages remain encrypted under the old key. Keep old keys if you want to decrypt
  older messages.
- The relayer is required for decrypting the stored encrypted key; availability depends on Zama infrastructure.
- Keys are generated locally and never persisted beyond memory unless the user stores them externally.

## Limitations

- Only plaintext strings are supported (no attachments).
- No on-chain access sharing or message deletion yet.
- No automatic re-encryption on key rotation.

## Future Roadmap

- Message labels, tags, and client-side search.
- Multi-recipient boxes with per-recipient access control.
- Per-message key rotation and re-encryption workflows.
- Optional off-chain storage for large payloads with on-chain hashes.
- Improved UX for relayer requests and key recovery.
- Additional network support beyond Sepolia.

## License

BSD-3-Clause-Clear. See `LICENSE`.
