# Blockchain-Based Blue Carbon Registry and MRV System

A full-stack Monitoring, Reporting, and Verification (MRV) web application and blockchain registry prototype for coastal blue carbon ecosystems (**Mangrove**, **Seagrass**, and **Salt Marsh**).

> **Academic / Prototype Notice:** This software is a college engineering prototype for learning and demonstration. Carbon records, verification workflows, local blockchain transactions, and credit issuances in this system do not represent real-world environmental certification or tradable carbon offsets.

## Project Structure

```text
Blockchain MRV project/
├── backend/       # Python FastAPI REST API + SQLAlchemy + SQLite
├── frontend/      # React + Vite responsive environmental dashboard
├── blockchain/    # Solidity smart contracts + Hardhat local network
├── .gitignore     # Excludes secrets, virtual environments, node_modules, DBs
└── README.md
```

## Technology Stack

- **Frontend:** React.js, Vite, HTML5, CSS3, JavaScript
- **Backend:** Python 3.13, FastAPI, SQLAlchemy ORM, SQLite
- **Blockchain:** Solidity, Hardhat (local development network)
- **Version Control:** Git & GitHub

## Core Modules (Planned Step-by-Step Build)

1. **Authentication & RBAC:** Registration and login for Admin, Project Owner, Field Surveyor, Verifier, Regulator, and Credit Buyer.
2. **Blue Carbon Project Registry:** Register Mangrove, Seagrass, and Salt Marsh projects with location, area, owner, and status.
3. **MRV Monitoring:** Submit monitoring records, environmental metrics, and evidence files with SHA-256 digital hashes.
4. **Verification Management:** Verifier review workflow (approve/reject, remarks, history).
5. **Blockchain Registry:** Store project/record hashes and key status changes on-chain (keeping files and sensitive user data off-chain).
6. **Carbon Credit Management:** Verified-only credit issuance, transfers, and retirement with duplicate/double-count prevention.
7. **Analytics Dashboard:** Live totals, ecosystem breakdown, verification queues, and recent activity feed.

## Local Setup

Setup and run instructions will be added here as each module (`backend`, `frontend`, `blockchain`) is built and verified.
