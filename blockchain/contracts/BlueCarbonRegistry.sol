// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/**
 * @title BlueCarbonRegistry
 * @notice Tamper-evident on-chain registry for coastal blue carbon projects,
 *         verified MRV evidence hashes, and non-duplicable carbon credit lifecycles.
 * @dev Never stores personal user information (emails, names, passwords) or large files.
 *      Only numeric IDs, cryptographic SHA-256 hashes, ecosystem tags, and status strings are stored.
 */
contract BlueCarbonRegistry {
    address public immutable registryOperator;

    struct OnChainProject {
        uint256 projectId;
        bytes32 recordHash;
        string ecosystemType;
        string status;
        uint256 updatedAt;
        bool exists;
    }

    struct OnChainMRVVerification {
        uint256 mrvId;
        uint256 projectId;
        bytes32 evidenceSha256;
        bytes32 verificationHash;
        string decision;
        uint256 anchoredAt;
        bool exists;
    }

    struct OnChainCredit {
        uint256 creditId;
        uint256 mrvId;
        uint256 projectId;
        uint256 quantityCentiTonnes; // CO2e * 100 for fixed-point integer accounting
        bytes32 holderRefHash;       // Anonymized SHA-256 holder reference (no PII)
        string status;               // "Issued" or "Retired"
        bytes32 lastTxContextHash;
        uint256 updatedAt;
        bool exists;
    }

    mapping(uint256 => OnChainProject) private projects;
    mapping(uint256 => OnChainMRVVerification) private mrvVerifications;
    mapping(uint256 => OnChainCredit) private credits;
    // Enforces 1:1 link between an MRV record and issued credit batch to prevent duplicate issuance.
    mapping(uint256 => uint256) public mrvToCreditId;

    uint256 public totalAnchoredProjects;
    uint256 public totalAnchoredVerifications;
    uint256 public totalIssuedCredits;

    event ProjectAnchored(
        uint256 indexed projectId,
        bytes32 recordHash,
        string ecosystemType,
        string status,
        uint256 timestamp
    );

    event MRVVerificationAnchored(
        uint256 indexed mrvId,
        uint256 indexed projectId,
        bytes32 evidenceSha256,
        bytes32 verificationHash,
        string decision,
        uint256 timestamp
    );

    event CreditIssued(
        uint256 indexed creditId,
        uint256 indexed mrvId,
        uint256 indexed projectId,
        uint256 quantityCentiTonnes,
        bytes32 holderRefHash,
        uint256 timestamp
    );

    event CreditTransferred(
        uint256 indexed creditId,
        bytes32 indexed fromHolderRefHash,
        bytes32 indexed toHolderRefHash,
        uint256 timestamp
    );

    event CreditRetired(
        uint256 indexed creditId,
        bytes32 indexed holderRefHash,
        bytes32 reasonHash,
        uint256 timestamp
    );

    modifier onlyOperator() {
        require(msg.sender == registryOperator, "Caller is not registry operator");
        _;
    }

    constructor() {
        registryOperator = msg.sender;
    }

    function anchorProject(
        uint256 projectId,
        bytes32 recordHash,
        string calldata ecosystemType,
        string calldata status
    ) external onlyOperator {
        require(projectId > 0, "Invalid projectId");
        require(recordHash != bytes32(0), "Empty recordHash");
        require(bytes(ecosystemType).length > 0, "Empty ecosystemType");
        require(bytes(status).length > 0, "Empty status");

        if (!projects[projectId].exists) {
            totalAnchoredProjects += 1;
        }

        projects[projectId] = OnChainProject({
            projectId: projectId,
            recordHash: recordHash,
            ecosystemType: ecosystemType,
            status: status,
            updatedAt: block.timestamp,
            exists: true
        });

        emit ProjectAnchored(projectId, recordHash, ecosystemType, status, block.timestamp);
    }

    function anchorMRVVerification(
        uint256 mrvId,
        uint256 projectId,
        bytes32 evidenceSha256,
        bytes32 verificationHash,
        string calldata decision
    ) external onlyOperator {
        require(mrvId > 0 && projectId > 0, "Invalid MRV or project ID");
        require(evidenceSha256 != bytes32(0), "Empty evidence hash");
        require(verificationHash != bytes32(0), "Empty verification hash");
        require(!mrvVerifications[mrvId].exists, "MRV verification already anchored");

        totalAnchoredVerifications += 1;
        mrvVerifications[mrvId] = OnChainMRVVerification({
            mrvId: mrvId,
            projectId: projectId,
            evidenceSha256: evidenceSha256,
            verificationHash: verificationHash,
            decision: decision,
            anchoredAt: block.timestamp,
            exists: true
        });

        emit MRVVerificationAnchored(
            mrvId,
            projectId,
            evidenceSha256,
            verificationHash,
            decision,
            block.timestamp
        );
    }

    function issueCredit(
        uint256 creditId,
        uint256 mrvId,
        uint256 projectId,
        uint256 quantityCentiTonnes,
        bytes32 holderRefHash
    ) external onlyOperator {
        require(creditId > 0 && mrvId > 0 && projectId > 0, "Invalid identifiers");
        require(quantityCentiTonnes > 0, "Quantity must be positive");
        require(holderRefHash != bytes32(0), "Empty holderRefHash");
        require(!credits[creditId].exists, "Credit ID already exists");
        require(mrvToCreditId[mrvId] == 0, "Duplicate issuance blocked for MRV record");

        mrvToCreditId[mrvId] = creditId;
        totalIssuedCredits += 1;

        credits[creditId] = OnChainCredit({
            creditId: creditId,
            mrvId: mrvId,
            projectId: projectId,
            quantityCentiTonnes: quantityCentiTonnes,
            holderRefHash: holderRefHash,
            status: "Issued",
            lastTxContextHash: bytes32(0),
            updatedAt: block.timestamp,
            exists: true
        });

        emit CreditIssued(
            creditId,
            mrvId,
            projectId,
            quantityCentiTonnes,
            holderRefHash,
            block.timestamp
        );
    }

    function transferCredit(uint256 creditId, bytes32 newHolderRefHash) external onlyOperator {
        OnChainCredit storage credit = credits[creditId];
        require(credit.exists, "Credit not anchored");
        require(
            keccak256(bytes(credit.status)) == keccak256(bytes("Issued")),
            "Only Issued credits can be transferred"
        );
        require(newHolderRefHash != bytes32(0), "Empty recipient hash");
        require(newHolderRefHash != credit.holderRefHash, "Cannot transfer to same holder");

        bytes32 previousHolder = credit.holderRefHash;
        credit.holderRefHash = newHolderRefHash;
        credit.updatedAt = block.timestamp;

        emit CreditTransferred(creditId, previousHolder, newHolderRefHash, block.timestamp);
    }

    function retireCredit(uint256 creditId, bytes32 reasonHash) external onlyOperator {
        OnChainCredit storage credit = credits[creditId];
        require(credit.exists, "Credit not anchored");
        require(
            keccak256(bytes(credit.status)) == keccak256(bytes("Issued")),
            "Credit already retired"
        );

        credit.status = "Retired";
        credit.lastTxContextHash = reasonHash;
        credit.updatedAt = block.timestamp;

        emit CreditRetired(creditId, credit.holderRefHash, reasonHash, block.timestamp);
    }

    function getProject(uint256 projectId) external view returns (OnChainProject memory) {
        return projects[projectId];
    }

    function getMRVVerification(
        uint256 mrvId
    ) external view returns (OnChainMRVVerification memory) {
        return mrvVerifications[mrvId];
    }

    function getCredit(uint256 creditId) external view returns (OnChainCredit memory) {
        return credits[creditId];
    }
}
