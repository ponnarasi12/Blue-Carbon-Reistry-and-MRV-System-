"""Web3 integration with the local Hardhat BlueCarbonRegistry smart contract.

All transactions are executed against a real Ethereum JSON-RPC node (Hardhat).
If the node or deployed contract is unavailable, methods raise HTTP 503 rather
than fabricating fake transaction hashes.
"""

from datetime import datetime, timezone
import hashlib
import json
import os
import pathlib
from typing import Any

from fastapi import HTTPException, status
from web3 import Web3

from app.config import get_settings

PROJECT_ROOT = pathlib.Path(__file__).resolve().parents[2]
DEFAULT_ABI_PATH = PROJECT_ROOT / "blockchain" / "abi" / "BlueCarbonRegistry.json"
DEFAULT_DEPLOY_PATH = PROJECT_ROOT / "blockchain" / "deployments" / "localhost.json"


def to_bytes32(hex_or_text: str | None) -> bytes:
    """Normalize a 0x-prefixed SHA-256 hex digest (or fallback text) into 32 bytes."""
    if not hex_or_text:
        return b"\x00" * 32
    cleaned = hex_or_text.strip()
    if cleaned.startswith("0x"):
        raw_hex = cleaned[2:]
        if len(raw_hex) == 64:
            return bytes.fromhex(raw_hex)
    return hashlib.sha256(cleaned.encode("utf-8")).digest()


def anonymize_holder_ref(user_id: int) -> bytes:
    """Return a non-PII SHA-256 bytes32 holder reference for on-chain storage."""
    return hashlib.sha256(f"blue-carbon-holder:{user_id}".encode("utf-8")).digest()


def _resolve_rpc_url() -> str:
    return os.environ.get("BLOCKCHAIN_RPC_URL") or get_settings().blockchain_rpc_url


def _resolve_deployment_info() -> tuple[str, list[dict[str, Any]]]:
    abi_path = pathlib.Path(
        os.environ.get("BLOCKCHAIN_ABI_PATH") or DEFAULT_ABI_PATH
    )
    if not abi_path.exists():
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=(
                "Smart contract ABI not found. Compile and deploy BlueCarbonRegistry "
                "using Hardhat first."
            ),
        )
    abi = json.loads(abi_path.read_text(encoding="utf-8"))

    address = (
        os.environ.get("BLOCKCHAIN_CONTRACT_ADDRESS")
        or get_settings().blockchain_contract_address
    ).strip()

    if not address:
        deploy_path = pathlib.Path(
            os.environ.get("BLOCKCHAIN_DEPLOY_PATH") or DEFAULT_DEPLOY_PATH
        )
        if deploy_path.exists():
            deploy_data = json.loads(deploy_path.read_text(encoding="utf-8"))
            address = str(deploy_data.get("contractAddress", "")).strip()

    if not address or not Web3.is_address(address):
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=(
                "BlueCarbonRegistry contract address is not configured or deployed. "
                "Run Hardhat deploy script first."
            ),
        )
    return Web3.to_checksum_address(address), abi


def get_blockchain_status() -> dict[str, Any]:
    """Inspect live Hardhat RPC connectivity and deployed BlueCarbonRegistry state."""
    rpc_url = _resolve_rpc_url()
    w3 = Web3(Web3.HTTPProvider(rpc_url, request_kwargs={"timeout": 3}))
    if not w3.is_connected():
        return {
            "connected": False,
            "rpc_url": rpc_url,
            "chain_id": None,
            "block_number": None,
            "contract_address": None,
            "contract_deployed": False,
            "total_anchored_projects": 0,
            "total_anchored_verifications": 0,
            "total_issued_credits": 0,
            "error": f"Cannot reach Ethereum RPC node at {rpc_url}",
        }

    chain_id = int(w3.eth.chain_id)
    block_number = int(w3.eth.block_number)

    try:
        contract_address, abi = _resolve_deployment_info()
    except HTTPException as exc:
        return {
            "connected": True,
            "rpc_url": rpc_url,
            "chain_id": chain_id,
            "block_number": block_number,
            "contract_address": None,
            "contract_deployed": False,
            "total_anchored_projects": 0,
            "total_anchored_verifications": 0,
            "total_issued_credits": 0,
            "error": str(exc.detail),
        }

    code = w3.eth.get_code(contract_address)
    if not code or len(code) == 0:
        return {
            "connected": True,
            "rpc_url": rpc_url,
            "chain_id": chain_id,
            "block_number": block_number,
            "contract_address": contract_address,
            "contract_deployed": False,
            "total_anchored_projects": 0,
            "total_anchored_verifications": 0,
            "total_issued_credits": 0,
            "error": (
                f"No contract bytecode found at {contract_address}. "
                "Redeploy BlueCarbonRegistry to the running Hardhat node."
            ),
        }

    contract = w3.eth.contract(address=contract_address, abi=abi)
    return {
        "connected": True,
        "rpc_url": rpc_url,
        "chain_id": chain_id,
        "block_number": block_number,
        "contract_address": contract_address,
        "contract_deployed": True,
        "total_anchored_projects": int(contract.functions.totalAnchoredProjects().call()),
        "total_anchored_verifications": int(
            contract.functions.totalAnchoredVerifications().call()
        ),
        "total_issued_credits": int(contract.functions.totalIssuedCredits().call()),
        "error": None,
    }


def _get_connected_contract():
    """Return (w3, contract, contract_address, operator_private_key, sender_address)."""
    rpc_url = _resolve_rpc_url()
    w3 = Web3(Web3.HTTPProvider(rpc_url, request_kwargs={"timeout": 5}))
    if not w3.is_connected():
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=f"Blockchain node is unreachable at {rpc_url}. Start Hardhat node first.",
        )

    contract_address, abi = _resolve_deployment_info()
    code = w3.eth.get_code(contract_address)
    if not code or len(code) == 0:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=(
                f"Contract not found on-chain at {contract_address}. "
                "Deploy BlueCarbonRegistry to the running Hardhat node."
            ),
        )

    contract = w3.eth.contract(address=contract_address, abi=abi)
    private_key = (
        os.environ.get("BLOCKCHAIN_OPERATOR_PRIVATE_KEY")
        or get_settings().blockchain_operator_private_key
    ).strip()

    if private_key:
        acct = w3.eth.account.from_key(private_key)
        sender_address = acct.address
    else:
        accounts = w3.eth.accounts
        if not accounts:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="No unlocked RPC account and no BLOCKCHAIN_OPERATOR_PRIVATE_KEY configured.",
            )
        sender_address = accounts[0]

    return w3, contract, contract_address, private_key, sender_address


def _send_contract_tx(fn_call) -> dict[str, Any]:
    """Execute a state-changing contract call and wait for a verified receipt."""
    w3, _contract, contract_address, private_key, sender = _get_connected_contract()

    try:
        if private_key:
            nonce = w3.eth.get_transaction_count(sender)
            tx = fn_call.build_transaction(
                {
                    "from": sender,
                    "nonce": nonce,
                    "chainId": w3.eth.chain_id,
                    "gas": 400_000,
                    "gasPrice": w3.eth.gas_price,
                }
            )
            signed = w3.eth.account.sign_transaction(tx, private_key=private_key)
            tx_hash_bytes = w3.eth.send_raw_transaction(signed.raw_transaction)
        else:
            tx_hash_bytes = fn_call.transact({"from": sender, "gas": 400_000})

        receipt = w3.eth.wait_for_transaction_receipt(tx_hash_bytes, timeout=20)
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"On-chain transaction failed: {exc}",
        ) from exc

    if int(receipt.get("status", 0)) != 1:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="On-chain transaction reverted during execution.",
        )

    block = w3.eth.get_block(receipt["blockNumber"])
    tx_hex = receipt["transactionHash"].hex()
    if not tx_hex.startswith("0x"):
        tx_hex = f"0x{tx_hex}"

    return {
        "tx_hash": tx_hex,
        "block_number": int(receipt["blockNumber"]),
        "chain_id": int(w3.eth.chain_id),
        "gas_used": int(receipt["gasUsed"]),
        "contract_address": contract_address,
        "block_timestamp": datetime.fromtimestamp(int(block["timestamp"]), tz=timezone.utc),
    }


def anchor_project_on_chain(
    *, project_id: int, record_hash: str, ecosystem_type: str, project_status: str
) -> dict[str, Any]:
    """Record or update a project hash & status on BlueCarbonRegistry."""
    _w3, contract, *_rest = _get_connected_contract()
    fn = contract.functions.anchorProject(
        project_id,
        to_bytes32(record_hash),
        ecosystem_type,
        project_status,
    )
    return _send_contract_tx(fn)


def anchor_verification_on_chain(
    *,
    mrv_id: int,
    project_id: int,
    evidence_sha256: str,
    verification_hash: str,
    decision: str,
) -> dict[str, Any]:
    """Anchor an MRV verification decision and evidence hash on BlueCarbonRegistry."""
    _w3, contract, *_rest = _get_connected_contract()
    fn = contract.functions.anchorMRVVerification(
        mrv_id,
        project_id,
        to_bytes32(evidence_sha256),
        to_bytes32(verification_hash),
        decision,
    )
    return _send_contract_tx(fn)


def issue_credit_on_chain(
    *,
    credit_id: int,
    mrv_id: int,
    project_id: int,
    quantity_tco2e: float,
    holder_user_id: int,
) -> dict[str, Any]:
    """Issue a verified carbon credit batch on-chain (prevents duplicate MRV minting)."""
    _w3, contract, *_rest = _get_connected_contract()
    centi_tonnes = max(1, int(round(quantity_tco2e * 100)))
    fn = contract.functions.issueCredit(
        credit_id,
        mrv_id,
        project_id,
        centi_tonnes,
        anonymize_holder_ref(holder_user_id),
    )
    return _send_contract_tx(fn)


def transfer_credit_on_chain(*, credit_id: int, to_user_id: int) -> dict[str, Any]:
    """Record a credit ownership transfer on-chain using anonymized holder hashes."""
    _w3, contract, *_rest = _get_connected_contract()
    fn = contract.functions.transferCredit(credit_id, anonymize_holder_ref(to_user_id))
    return _send_contract_tx(fn)


def retire_credit_on_chain(*, credit_id: int, reason: str) -> dict[str, Any]:
    """Permanently retire a carbon credit batch on-chain."""
    _w3, contract, *_rest = _get_connected_contract()
    fn = contract.functions.retireCredit(credit_id, to_bytes32(reason))
    return _send_contract_tx(fn)


def read_on_chain_project(project_id: int) -> dict[str, Any]:
    """Read anchored project struct directly from the smart contract."""
    _w3, contract, *_rest = _get_connected_contract()
    res = contract.functions.getProject(project_id).call()
    return {
        "project_id": int(res[0]),
        "record_hash": "0x" + bytes(res[1]).hex(),
        "ecosystem_type": res[2],
        "status": res[3],
        "updated_at": int(res[4]),
        "exists": bool(res[5]),
    }


def read_on_chain_verification(mrv_id: int) -> dict[str, Any]:
    """Read anchored MRV verification struct directly from the smart contract."""
    _w3, contract, *_rest = _get_connected_contract()
    res = contract.functions.getMRVVerification(mrv_id).call()
    return {
        "mrv_id": int(res[0]),
        "project_id": int(res[1]),
        "evidence_sha256": "0x" + bytes(res[2]).hex(),
        "verification_hash": "0x" + bytes(res[3]).hex(),
        "decision": res[4],
        "anchored_at": int(res[5]),
        "exists": bool(res[6]),
    }


def read_on_chain_credit(credit_id: int) -> dict[str, Any]:
    """Read anchored carbon credit struct directly from the smart contract."""
    _w3, contract, *_rest = _get_connected_contract()
    res = contract.functions.getCredit(credit_id).call()
    return {
        "credit_id": int(res[0]),
        "mrv_id": int(res[1]),
        "project_id": int(res[2]),
        "quantity_tco2e": round(int(res[3]) / 100.0, 2),
        "holder_ref_hash": "0x" + bytes(res[4]).hex(),
        "status": res[5],
        "updated_at": int(res[7]),
        "exists": bool(res[8]),
    }
