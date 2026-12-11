// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title MonchelNftHold
/// @notice Timed NFT holds. The owner sends the NFT in. Only the recipient can take it out, and only after unlockTime.
///         Creating a hold stamps 25 $MONCHEL: half burns, half goes to promoWallet.
///         No function lets an admin move a locked NFT.
interface IERC20 {
    function balanceOf(address account) external view returns (uint256);
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
}

interface IERC721 {
    function ownerOf(uint256 tokenId) external view returns (address);
}

contract MonchelNftHold {
    uint256 public constant STAMP = 25 ether;
    uint256 public constant MIN_LOCK = 1 hours;
    uint256 public constant NOTE_MAX = 140;
    address public constant MONCHEL = 0xB6842737e2a6d5a92aBA03eD0CCA578303E87777;
    address public constant BURN = 0x000000000000000000000000000000000000dEaD;

    address public immutable promoWallet;

    struct Shell {
        address collection;
        address sender;
        address recipient;
        uint256 tokenId;
        uint256 unlockTime;
        bool claimed;
        string note;
    }

    Shell[] private shells;
    uint256 private entered;

    event ShellCreated(
        uint256 indexed id,
        address indexed sender,
        address indexed recipient,
        address collection,
        uint256 tokenId,
        uint256 unlockTime
    );
    event ShellClaimed(uint256 indexed id, address indexed recipient);

    modifier nonReentrant() {
        require(entered == 0, "reenter");
        entered = 1;
        _;
        entered = 0;
    }

    /// @param promoWallet_ Receives half of every stamp. Set once, at deploy.
    constructor(address promoWallet_) {
        require(promoWallet_ != address(0) && promoWallet_ != address(this), "promo");
        promoWallet = promoWallet_;
    }

    /// @notice The owner calls safeTransferFrom on the NFT, to this contract, with data
    ///         abi.encode(recipient, unlockTime, note). This records the hold.
    function onERC721Received(address, address from, uint256 tokenId, bytes calldata data) external nonReentrant returns (bytes4) {
        require(from != address(0) && from != address(this), "from");
        (address recipient, uint256 unlockTime, string memory note) = abi.decode(data, (address, uint256, string));
        require(recipient != address(0), "recipient");
        require(unlockTime >= block.timestamp + MIN_LOCK, "unlock");
        require(bytes(note).length <= NOTE_MAX, "note");
        require(IERC721(msg.sender).ownerOf(tokenId) == address(this), "escrow");
        _stamp(from);
        uint256 id = shells.length;
        shells.push(
            Shell({
                collection: msg.sender,
                sender: from,
                recipient: recipient,
                tokenId: tokenId,
                unlockTime: unlockTime,
                claimed: false,
                note: note
            })
        );
        emit ShellCreated(id, from, recipient, msg.sender, tokenId, unlockTime);
        return this.onERC721Received.selector;
    }

    /// @notice LilStars sends an ERC-1155 reward with the NFT. Accept it. Do not open a shell.
    function onERC1155Received(address, address, uint256, uint256, bytes calldata) external pure returns (bytes4) {
        return this.onERC1155Received.selector;
    }

    function onERC1155BatchReceived(address, address, uint256[] calldata, uint256[] calldata, bytes calldata)
        external
        pure
        returns (bytes4)
    {
        return this.onERC1155BatchReceived.selector;
    }

    function supportsInterface(bytes4 id) external pure returns (bool) {
        return id == 0x01ffc9a7 || id == 0x150b7a02 || id == 0x4e2312e0;
    }

    /// @notice Recipient claims after unlockTime. Marked claimed before the NFT moves.
    function claim(uint256 id) external nonReentrant {
        require(id < shells.length, "id");
        Shell storage shell = shells[id];
        require(msg.sender == shell.recipient, "who");
        require(block.timestamp >= shell.unlockTime, "early");
        require(!shell.claimed, "claimed");
        shell.claimed = true;
        _safeTransferFrom(shell.collection, address(this), msg.sender, shell.tokenId);
        emit ShellClaimed(id, msg.sender);
    }

    function getShell(uint256 id) external view returns (Shell memory) {
        require(id < shells.length, "id");
        return shells[id];
    }

    function shellCount() external view returns (uint256) {
        return shells.length;
    }

    receive() external payable {
        revert("amount");
    }

    /// @dev Pull 25 $MONCHEL from the NFT sender, then send it all out.
    function _stamp(address payer) private {
        uint256 beforeBal = IERC20(MONCHEL).balanceOf(address(this));
        _transferFrom(MONCHEL, payer, address(this), STAMP);
        require(IERC20(MONCHEL).balanceOf(address(this)) - beforeBal == STAMP, "stamp");
        uint256 half = STAMP / 2;
        _transfer(MONCHEL, BURN, half);
        _transfer(MONCHEL, promoWallet, STAMP - half);
    }

    function _safeTransferFrom(address collection, address from, address to, uint256 tokenId) private {
        _call(collection, abi.encodeWithSignature("safeTransferFrom(address,address,uint256)", from, to, tokenId));
    }

    function _transferFrom(address token, address from, address to, uint256 amount) private {
        _call(token, abi.encodeWithSelector(IERC20.transferFrom.selector, from, to, amount));
    }

    function _transfer(address token, address to, uint256 amount) private {
        _call(token, abi.encodeWithSelector(IERC20.transfer.selector, to, amount));
    }

    function _call(address token, bytes memory data) private {
        (bool ok, bytes memory ret) = token.call(data);
        require(ok, "transfer");
        if (ret.length > 0) {
            require(abi.decode(ret, (bool)), "transfer");
        }
    }
}
