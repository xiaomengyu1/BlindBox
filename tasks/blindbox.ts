import { task } from "hardhat/config";
import type { TaskArguments } from "hardhat/types";
import crypto from "crypto";
import { Wallet, getAddress } from "ethers";

function deriveKey(address: string): Buffer {
  return crypto.createHash("sha256").update(address.toLowerCase()).digest();
}

function encryptWithAddress(address: string, message: string): string {
  const key = deriveKey(address);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(message, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("base64")}:${Buffer.concat([encrypted, tag]).toString("base64")}`;
}

async function getDeployment(hre: any, addressOverride?: string) {
  const deployment = addressOverride ? { address: addressOverride } : await hre.deployments.get("BlindBox");
  const contract = await hre.ethers.getContractAt("BlindBox", deployment.address);
  return { deployment, contract };
}

task("task:address", "Prints the BlindBox address").setAction(async function (_taskArguments: TaskArguments, hre) {
  const { deployment } = await getDeployment(hre);
  console.log("BlindBox address is " + deployment.address);
});

task("task:create-box", "Creates a new box with a provided or random address key")
  .addOptionalParam("address", "Optionally specify the BlindBox contract address")
  .addOptionalParam("key", "Plaintext address to encrypt as the secret key (defaults to random)")
  .setAction(async function (taskArguments: TaskArguments, hre) {
    const { contract, deployment } = await getDeployment(hre, taskArguments.address);
    const signers = await hre.ethers.getSigners();
    const owner = signers[0];
    const targetKey = getAddress(taskArguments.key ?? Wallet.createRandom().address);

    await hre.fhevm.initializeCLIApi();

    const encryptedKey = await hre.fhevm
      .createEncryptedInput(deployment.address, owner.address)
      .addAddress(targetKey)
      .encrypt();

    const tx = await contract.connect(owner).createBox(encryptedKey.handles[0], encryptedKey.inputProof);
    console.log(`Creating box for ${owner.address} using key ${targetKey}...`);
    await tx.wait();
    console.log(`Box created at ${deployment.address}`);
  });

task("task:rotate-key", "Rotates the caller box key with a fresh encrypted address")
  .addOptionalParam("address", "Optionally specify the BlindBox contract address")
  .addOptionalParam("key", "Plaintext address to encrypt as the new key (defaults to random)")
  .setAction(async function (taskArguments: TaskArguments, hre) {
    const { contract, deployment } = await getDeployment(hre, taskArguments.address);
    const [owner] = await hre.ethers.getSigners();
    const targetKey = getAddress(taskArguments.key ?? Wallet.createRandom().address);

    await hre.fhevm.initializeCLIApi();

    const encryptedKey = await hre.fhevm
      .createEncryptedInput(deployment.address, owner.address)
      .addAddress(targetKey)
      .encrypt();

    const tx = await contract.connect(owner).rotateBoxKey(encryptedKey.handles[0], encryptedKey.inputProof);
    console.log(`Rotating key for ${owner.address} using ${targetKey}...`);
    await tx.wait();
    console.log("Key rotated");
  });

task("task:store-message", "Encrypts a message with the provided address and stores it in your box")
  .addParam("message", "The plaintext message to encrypt")
  .addParam("key", "The plaintext address key used for encryption")
  .addOptionalParam("address", "Optionally specify the BlindBox contract address")
  .setAction(async function (taskArguments: TaskArguments, hre) {
    const { contract, deployment } = await getDeployment(hre, taskArguments.address);
    const [owner] = await hre.ethers.getSigners();

    const cipher = encryptWithAddress(taskArguments.key, taskArguments.message);
    console.log(`Cipher payload: ${cipher}`);

    const tx = await contract.connect(owner).storeEncryptedMessage(cipher);
    console.log(`Storing encrypted message for ${owner.address} on ${deployment.address}...`);
    await tx.wait();
    console.log("Message stored");
  });

task("task:get-box", "Reads box metadata for a given owner")
  .addOptionalParam("address", "Optionally specify the BlindBox contract address")
  .addOptionalParam("owner", "Owner address to query (defaults to signer 0)")
  .setAction(async function (taskArguments: TaskArguments, hre) {
    const { contract, deployment } = await getDeployment(hre, taskArguments.address);
    const [owner] = await hre.ethers.getSigners();
    const target = taskArguments.owner ?? owner.address;

    try {
      const box = await contract.getBox(target);
      console.log(`BlindBox at ${deployment.address}`);
      console.log(`owner        : ${target}`);
      console.log(`createdAt    : ${box[1].toString()}`);
      console.log(`updatedAt    : ${box[2].toString()}`);
      console.log(`messageCount : ${box[3].toString()}`);
      console.log(`encryptedKey : ${box[0]}`);
    } catch (error) {
      console.error(`Failed to read box for ${target}:`, error);
    }
  });

task("task:list-messages", "Lists all encrypted messages for a given owner")
  .addOptionalParam("address", "Optionally specify the BlindBox contract address")
  .addOptionalParam("owner", "Owner address to query (defaults to signer 0)")
  .setAction(async function (taskArguments: TaskArguments, hre) {
    const { contract, deployment } = await getDeployment(hre, taskArguments.address);
    const [owner] = await hre.ethers.getSigners();
    const target = taskArguments.owner ?? owner.address;

    try {
      const messages = await contract.getMessages(target);
      console.log(`Found ${messages.length} message(s) for ${target} on ${deployment.address}`);
      messages.forEach((m: any, index: number) => {
        console.log(`#${index} @ ${m.createdAt.toString()} -> ${m.payload}`);
      });
    } catch (error) {
      console.error(`Failed to read messages for ${target}:`, error);
    }
  });
