const fs = require("fs");
const path = require("path");
const hre = require("hardhat");

async function main() {
  const [deployer] = await hre.ethers.getSigners();
  const network = await hre.ethers.provider.getNetwork();

  const Factory = await hre.ethers.getContractFactory("BlueCarbonRegistry");
  const contract = await Factory.deploy();
  await contract.waitForDeployment();

  const contractAddress = await contract.getAddress();
  const artifact = await hre.artifacts.readArtifact("BlueCarbonRegistry");

  const abiDir = path.join(__dirname, "..", "abi");
  fs.mkdirSync(abiDir, { recursive: true });
  fs.writeFileSync(
    path.join(abiDir, "BlueCarbonRegistry.json"),
    JSON.stringify(artifact.abi, null, 2),
    "utf-8"
  );

  const deployDir = path.join(__dirname, "..", "deployments");
  fs.mkdirSync(deployDir, { recursive: true });
  const deploymentPayload = {
    contractName: "BlueCarbonRegistry",
    contractAddress,
    deployer: deployer.address,
    chainId: Number(network.chainId),
    deployedAt: new Date().toISOString(),
  };
  fs.writeFileSync(
    path.join(deployDir, "localhost.json"),
    JSON.stringify(deploymentPayload, null, 2),
    "utf-8"
  );

  console.log("BlueCarbonRegistry deployed to:", contractAddress);
  console.log("Deployer:", deployer.address, "Chain ID:", Number(network.chainId));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
