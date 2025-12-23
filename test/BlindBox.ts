import { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";
import { ethers, fhevm } from "hardhat";
import { BlindBox, BlindBox__factory } from "../types";
import { expect } from "chai";

type Signers = {
  owner: HardhatEthersSigner;
  other: HardhatEthersSigner;
};

async function deployFixture() {
  const factory = (await ethers.getContractFactory("BlindBox")) as BlindBox__factory;
  const contract = (await factory.deploy()) as BlindBox;
  const contractAddress = await contract.getAddress();
  return { contract, contractAddress };
}

describe("BlindBox", function () {
  let signers: Signers;
  let blindBox: BlindBox;
  let contractAddress: string;

  before(async function () {
    const ethSigners: HardhatEthersSigner[] = await ethers.getSigners();
    signers = { owner: ethSigners[0], other: ethSigners[1] };
  });

  beforeEach(async function () {
    if (!fhevm.isMock) {
      console.warn(`This hardhat test suite cannot run on Sepolia Testnet`);
      this.skip();
    }

    ({ contract: blindBox, contractAddress } = await deployFixture());
  });

  it("creates a box with an encrypted address key", async function () {
    const randomKey = ethers.Wallet.createRandom().address;

    const encryptedKey = await fhevm
      .createEncryptedInput(contractAddress, signers.owner.address)
      .addAddress(randomKey)
      .encrypt();

    await expect(
      blindBox.connect(signers.owner).createBox(encryptedKey.handles[0], encryptedKey.inputProof),
    ).to.emit(blindBox, "BoxCreated");

    const box = await blindBox.getBox(signers.owner.address);
    expect(box[3]).to.eq(0); // messageCount

    const clearKey = await fhevm.userDecryptEaddress(box[0], contractAddress, signers.owner);
    expect(clearKey).to.eq(ethers.getAddress(randomKey));
  });

  it("rejects duplicate boxes and missing boxes", async function () {
    const encryptedKey = await fhevm
      .createEncryptedInput(contractAddress, signers.owner.address)
      .addAddress(signers.owner.address)
      .encrypt();

    await blindBox.connect(signers.owner).createBox(encryptedKey.handles[0], encryptedKey.inputProof);

    await expect(
      blindBox.connect(signers.owner).createBox(encryptedKey.handles[0], encryptedKey.inputProof),
    ).to.be.revertedWithCustomError(blindBox, "BoxAlreadyExists");

    await expect(blindBox.getBox(signers.other.address)).to.be.revertedWithCustomError(
      blindBox,
      "BoxMissing",
    );
  });

  it("stores encrypted messages and tracks counts", async function () {
    const encryptedKey = await fhevm
      .createEncryptedInput(contractAddress, signers.owner.address)
      .addAddress(signers.owner.address)
      .encrypt();

    await blindBox.connect(signers.owner).createBox(encryptedKey.handles[0], encryptedKey.inputProof);

    const cipher = "iv:ciphertext";
    await expect(blindBox.connect(signers.owner).storeEncryptedMessage(cipher)).to.emit(
      blindBox,
      "MessageStored",
    );

    const box = await blindBox.getBox(signers.owner.address);
    expect(box[3]).to.eq(1);

    const messages = await blindBox.getMessages(signers.owner.address);
    expect(messages.length).to.eq(1);
    expect(messages[0].payload).to.eq(cipher);
  });

  it("rotates the key without resetting messages", async function () {
    const firstKey = await fhevm
      .createEncryptedInput(contractAddress, signers.owner.address)
      .addAddress(signers.owner.address)
      .encrypt();
    await blindBox.connect(signers.owner).createBox(firstKey.handles[0], firstKey.inputProof);

    const cipher = "iv:ciphertext";
    await blindBox.connect(signers.owner).storeEncryptedMessage(cipher);

    const newKeyPlain = ethers.Wallet.createRandom().address;
    const newEncryptedKey = await fhevm
      .createEncryptedInput(contractAddress, signers.owner.address)
      .addAddress(newKeyPlain)
      .encrypt();

    await expect(
      blindBox.connect(signers.owner).rotateBoxKey(newEncryptedKey.handles[0], newEncryptedKey.inputProof),
    ).to.emit(blindBox, "BoxKeyRotated");

    const box = await blindBox.getBox(signers.owner.address);
    expect(box[3]).to.eq(1);

    const decryptedNewKey = await fhevm.userDecryptEaddress(box[0], contractAddress, signers.owner);
    expect(decryptedNewKey).to.eq(ethers.getAddress(newKeyPlain));
  });
});
