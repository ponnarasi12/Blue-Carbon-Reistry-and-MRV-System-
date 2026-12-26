const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("BlueCarbonRegistry", function () {
  async function deployFixture() {
    const [operator, outsider] = await ethers.getSigners();
    const Registry = await ethers.getContractFactory("BlueCarbonRegistry");
    const registry = await Registry.deploy();
    await registry.waitForDeployment();
    return { registry, operator, outsider };
  }

  it("anchors projects and updates status without storing PII", async function () {
    const { registry, outsider } = await deployFixture();
    const hash1 = ethers.keccak256(ethers.toUtf8Bytes("project-v1"));
    const hash2 = ethers.keccak256(ethers.toUtf8Bytes("project-v2"));

    await expect(
      registry.connect(outsider).anchorProject(1, hash1, "Mangrove", "Registered")
    ).to.be.revertedWith("Caller is not registry operator");

    await registry.anchorProject(1, hash1, "Mangrove", "Registered");
    let proj = await registry.getProject(1);
    expect(proj.exists).to.equal(true);
    expect(proj.recordHash).to.equal(hash1);
    expect(proj.status).to.equal("Registered");
    expect(await registry.totalAnchoredProjects()).to.equal(1);

    await registry.anchorProject(1, hash2, "Mangrove", "Active");
    proj = await registry.getProject(1);
    expect(proj.recordHash).to.equal(hash2);
    expect(proj.status).to.equal("Active");
    expect(await registry.totalAnchoredProjects()).to.equal(1);
  });

  it("anchors MRV verification once and prevents overwriting", async function () {
    const { registry } = await deployFixture();
    const evHash = ethers.keccak256(ethers.toUtf8Bytes("pdf-bytes"));
    const verHash = ethers.keccak256(ethers.toUtf8Bytes("approved"));

    await registry.anchorMRVVerification(10, 1, evHash, verHash, "Approved");
    const stored = await registry.getMRVVerification(10);
    expect(stored.exists).to.equal(true);
    expect(stored.evidenceSha256).to.equal(evHash);
    expect(stored.decision).to.equal("Approved");

    await expect(
      registry.anchorMRVVerification(10, 1, evHash, verHash, "Rejected")
    ).to.be.revertedWith("MRV verification already anchored");
  });

  it("issues, transfers, retires credits and blocks duplicate issuance or double counting", async function () {
    const { registry } = await deployFixture();
    const ownerHash = ethers.keccak256(ethers.toUtf8Bytes("user:1"));
    const buyerHash = ethers.keccak256(ethers.toUtf8Bytes("user:5"));
    const reasonHash = ethers.keccak256(ethers.toUtf8Bytes("2026 offset retirement"));

    await registry.issueCredit(1, 10, 1, 19580, ownerHash);
    expect(await registry.totalIssuedCredits()).to.equal(1);

    await expect(
      registry.issueCredit(2, 10, 1, 19580, ownerHash)
    ).to.be.revertedWith("Duplicate issuance blocked for MRV record");

    await registry.transferCredit(1, buyerHash);
    let credit = await registry.getCredit(1);
    expect(credit.holderRefHash).to.equal(buyerHash);
    expect(credit.status).to.equal("Issued");

    await registry.retireCredit(1, reasonHash);
    credit = await registry.getCredit(1);
    expect(credit.status).to.equal("Retired");

    await expect(registry.transferCredit(1, ownerHash)).to.be.revertedWith(
      "Only Issued credits can be transferred"
    );
    await expect(registry.retireCredit(1, reasonHash)).to.be.revertedWith(
      "Credit already retired"
    );
  });
});
