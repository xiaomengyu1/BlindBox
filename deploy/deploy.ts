import { DeployFunction } from "hardhat-deploy/types";
import { HardhatRuntimeEnvironment } from "hardhat/types";

const func: DeployFunction = async function (hre: HardhatRuntimeEnvironment) {
  const { deployer } = await hre.getNamedAccounts();
  const { deploy } = hre.deployments;

  const deployedBlindBox = await deploy("BlindBox", {
    from: deployer,
    log: true,
  });

  console.log(`BlindBox contract: `, deployedBlindBox.address);
};
export default func;
func.id = "deploy_blindbox"; // id required to prevent reexecution
func.tags = ["BlindBox"];
