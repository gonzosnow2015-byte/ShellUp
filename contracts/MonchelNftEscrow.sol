// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title MonchelNftEscrow
/// @notice Buyer locks MON or an ERC-20. Seller delivers the NFT and is paid.
///         ERC-721 uses safeTransferFrom(..., data) with abi.encode(dealId).
///         ERC-1155 uses its own safeTransferFrom with the same data.
///         LilStars is a 721 that also requires this contract to be an ERC-1155 receiver.
interface IERC20 {
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
}

interface IERC165 {
    function supportsInterface(bytes4 interfaceId) external view returns (bool);
}

contract MonchelNftEscrow {
    uint256 public constant NOTE_MAX = 140;
    uint256 public constant MIN_DEADLINE = 1 minutes;
    bytes4 private constant ERC1155_ID = 0xd9b67a26;

    struct Deal {
        address collection;
        uint256 tokenId;
        address payment;
        uint256 amount;
        address buyer;
        uint64 deadline;
        bool sold;
        bool collected;
        bool cancelled;
        string note;
        uint256 qty;
        bool is1155;
    }

    Deal[] private book;
    uint256 private entered;

    error ZeroAmount();
    error BadCollection();
    error DeadlineTooSoon();
    error NotOpen();
    error Expired();
    error NotBuyer();
    error WrongToken();
    error Batch();

    event DealCreated(uint256 indexed id, address indexed buyer, address indexed collection, uint256 tokenId, uint256 qty, bool is1155);
    event DealSold(uint256 indexed id, address indexed seller);
    event DealCollected(uint256 indexed id);
    event DealCancelled(uint256 indexed id);

    modifier nonReentrant() {
        require(entered == 0, "reenter");
        entered = 1;
        _;
        entered = 0;
    }

    function nextId() external view returns (uint256) {
        return book.length;
    }

    function deals(uint256 id) external view returns (Deal memory) {
        require(id < book.length, "id");
        return book[id];
    }

    /// @notice Lock MON. qty is 1 for an ERC-721. payment is stored as address(0).
    function createNative(address collection, uint256 tokenId, uint256 qty, uint64 deadline, string calldata note)
        external
        payable
        nonReentrant
    {
        if (msg.value == 0) revert ZeroAmount();
        uint256 id = _open(collection, tokenId, qty, address(0), msg.value, deadline, note);
        emit DealCreated(id, msg.sender, collection, tokenId, qty, book[id].is1155);
    }

    /// @notice Lock an ERC-20. The contract pulls `amount` from the buyer.
    function createERC20(
        address collection,
        uint256 tokenId,
        uint256 qty,
        address payment,
        uint256 amount,
        uint64 deadline,
        string calldata note
    ) external nonReentrant {
        if (amount == 0 || payment == address(0)) revert ZeroAmount();
        _pull(payment, msg.sender, amount);
        uint256 id = _open(collection, tokenId, qty, payment, amount, deadline, note);
        emit DealCreated(id, msg.sender, collection, tokenId, qty, book[id].is1155);
    }

    function onERC721Received(address, address from, uint256 tokenId, bytes calldata data) external nonReentrant returns (bytes4) {
        uint256 id = abi.decode(data, (uint256));
        Deal storage deal = _openDeal(id);
        if (deal.is1155 || msg.sender != deal.collection || tokenId != deal.tokenId || deal.qty != 1) revert WrongToken();
        _paySeller(deal, from);
        emit DealSold(id, from);
        return this.onERC721Received.selector;
    }

    /// @notice Answers even when this is only a probe from a 721 such as LilStars.
    ///         A real 1155 sale is the only path that pays the seller.
    function onERC1155Received(address, address from, uint256 id, uint256 value, bytes calldata data)
        external
        returns (bytes4)
    {
        if (entered == 0 && data.length == 32) {
            uint256 dealId = abi.decode(data, (uint256));
            if (dealId < book.length) {
                Deal storage deal = book[dealId];
                if (
                    deal.is1155 && !deal.sold && !deal.cancelled && block.timestamp <= deal.deadline
                        && msg.sender == deal.collection && id == deal.tokenId && value == deal.qty
                ) {
                    entered = 1;
                    _paySeller(deal, from);
                    entered = 0;
                    emit DealSold(dealId, from);
                }
            }
        }
        return this.onERC1155Received.selector;
    }

    function onERC1155BatchReceived(address, address, uint256[] calldata, uint256[] calldata, bytes calldata)
        external
        pure
        returns (bytes4)
    {
        return this.onERC1155BatchReceived.selector;
    }

    /// @notice ERC-165. 1155 receiver id is required by collections such as LilStars.
    function supportsInterface(bytes4 id) external pure returns (bool) {
        return id == 0x01ffc9a7
            || id == this.onERC721Received.selector
            || id == this.onERC1155Received.selector ^ this.onERC1155BatchReceived.selector;
    }

    function cancel(uint256 id) external nonReentrant {
        Deal storage deal = _openDeal(id);
        if (msg.sender != deal.buyer) revert NotBuyer();
        deal.cancelled = true;
        _pay(deal.buyer, deal.payment, deal.amount);
        emit DealCancelled(id);
    }

    function collect(uint256 id) external nonReentrant {
        require(id < book.length, "id");
        Deal storage deal = book[id];
        if (msg.sender != deal.buyer) revert NotBuyer();
        if (!deal.sold || deal.collected || deal.cancelled) revert NotOpen();
        deal.collected = true;
        if (deal.is1155) {
            _call(
                deal.collection,
                abi.encodeWithSignature(
                    "safeTransferFrom(address,address,uint256,uint256,bytes)",
                    address(this),
                    deal.buyer,
                    deal.tokenId,
                    deal.qty,
                    ""
                )
            );
        } else {
            _call(
                deal.collection,
                abi.encodeWithSignature("safeTransferFrom(address,address,uint256)", address(this), deal.buyer, deal.tokenId)
            );
        }
        emit DealCollected(id);
    }

    function _open(
        address collection,
        uint256 tokenId,
        uint256 qty,
        address payment,
        uint256 amount,
        uint64 deadline,
        string calldata note
    ) private returns (uint256 id) {
        if (collection == address(0) || collection.code.length == 0) revert BadCollection();
        if (qty == 0) revert ZeroAmount();
        if (deadline < block.timestamp + MIN_DEADLINE) revert DeadlineTooSoon();
        require(bytes(note).length <= NOTE_MAX, "note");
        bool is1155 = _is1155(collection);
        if (!is1155 && qty != 1) revert WrongToken();
        id = book.length;
        book.push(
            Deal({
                collection: collection,
                tokenId: tokenId,
                payment: payment,
                amount: amount,
                buyer: msg.sender,
                deadline: deadline,
                sold: false,
                collected: false,
                cancelled: false,
                note: note,
                qty: qty,
                is1155: is1155
            })
        );
    }

    function _openDeal(uint256 id) private view returns (Deal storage deal) {
        require(id < book.length, "id");
        deal = book[id];
        if (deal.sold || deal.cancelled) revert NotOpen();
        if (block.timestamp > deal.deadline) revert Expired();
    }

    function _paySeller(Deal storage deal, address seller) private {
        require(seller != address(0) && seller != address(this), "from");
        deal.sold = true;
        _pay(seller, deal.payment, deal.amount);
    }

    function _is1155(address collection) private view returns (bool) {
        try IERC165(collection).supportsInterface(ERC1155_ID) returns (bool ok) {
            return ok;
        } catch {
            return false;
        }
    }

    function _pay(address to, address payment, uint256 amount) private {
        if (payment == address(0)) {
            (bool ok, ) = to.call{value: amount}("");
            require(ok, "pay");
        } else {
            _push(payment, to, amount);
        }
    }

    function _pull(address token, address from, uint256 amount) private {
        _call(token, abi.encodeWithSelector(IERC20.transferFrom.selector, from, address(this), amount));
    }

    function _push(address token, address to, uint256 amount) private {
        _call(token, abi.encodeWithSelector(IERC20.transfer.selector, to, amount));
    }

    function _call(address target, bytes memory data) private {
        (bool ok, bytes memory ret) = target.call(data);
        require(ok, "transfer");
        if (ret.length > 0) require(abi.decode(ret, (bool)), "transfer");
    }
}
