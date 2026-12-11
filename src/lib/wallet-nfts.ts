import { createServerFn } from "@tanstack/react-start";
import { createPublicClient, getAddress, http, isAddress } from "viem";

export type WalletNft = {
  collection: `0x${string}`;
  tokenId: string;
  picture: string;
  name: string;
  image: string;
  pendingArt?: boolean;
};

type AlchemyNft = {
  contract?: { address?: string; name?: string; symbol?: string };
  tokenId?: string;
  tokenUri?: string | { raw?: string };
  name?: string;
  image?: { cachedUrl?: string | null; thumbnailUrl?: string | null; pngUrl?: string | null; originalUrl?: string | null };
  raw?: { metadata?: { image?: string; name?: string } };
};

const CAP = 200;
const publicClient = createPublicClient({
  chain: {
    id: 143,
    name: "Monad",
    nativeCurrency: { name: "MON", symbol: "MON", decimals: 18 },
    rpcUrls: { default: { http: ["https://rpc.monad.xyz"] } },
    contracts: { multicall3: { address: "0xcA11bde05977b3631167028862bE2a173976CA11" } },
  },
  transport: http("https://rpc.monad.xyz", { timeout: 20_000 }),
});
const tokenUriAbi = [
  {
    type: "function",
    name: "tokenURI",
    stateMutability: "view",
    inputs: [{ name: "tokenId", type: "uint256" }],
    outputs: [{ name: "", type: "string" }],
  },
] as const;

const metadataIdAbi = [
  {
    type: "function",
    name: "metadataId",
    stateMutability: "view",
    inputs: [{ name: "tokenId", type: "uint256" }],
    outputs: [{ name: "", type: "uint256" }],
  },
] as const;

function nameNumber(name: string): string {
  return name.match(/#(\d+)/)?.[1] || "";
}

async function pictureIds(items: { collection: `0x${string}`; tokenId: string }[]): Promise<Map<string, string>> {
  const found = new Map<string, string>();
  for (let i = 0; i < items.length; i += 40) {
    const chunk = items.slice(i, i + 40);
    let rows: { status: string; result?: bigint }[] = [];
    try {
      rows = await publicClient.multicall({
        allowFailure: true,
        contracts: chunk.map((item) => ({
          address: item.collection,
          abi: metadataIdAbi,
          functionName: "metadataId" as const,
          args: [BigInt(item.tokenId)] as const,
        })),
      });
    } catch {
      continue;
    }
    chunk.forEach((item, index) => {
      const row = rows[index];
      if (row?.status !== "success" || row.result === undefined) return;
      const text = row.result.toString();
      if (text === "0") return;
      found.set(`${item.collection.toLowerCase()}:${item.tokenId}`, text);
    });
  }
  return found;
}

function ipfsPath(uri: string): string | null {
  const raw = uri.trim();
  if (raw.startsWith("ipfs://ipfs/")) return raw.slice("ipfs://ipfs/".length);
  if (raw.startsWith("ipfs://")) return raw.slice("ipfs://".length);
  return null;
}

function gatewayList(uri: string): string[] {
  const raw = uri.trim();
  const path = ipfsPath(raw);
  if (path) {
    return [
      `https://gateway.pinata.cloud/ipfs/${path}`,
      `https://ipfs.io/ipfs/${path}`,
      `https://dweb.link/ipfs/${path}`,
    ];
  }
  if (raw.startsWith("ar://")) return [`https://arweave.net/${raw.slice("ar://".length)}`];
  if (raw.startsWith("http://") || raw.startsWith("https://")) return [raw];
  return [];
}

function gateway(uri: string): string {
  return gatewayList(uri)[0] || uri.trim();
}

function tokenIdOf(raw: string): string {
  const id = raw.trim();
  if (!id) return "";
  try {
    return BigInt(id).toString();
  } catch {
    return "";
  }
}

function alchemyUri(nft: AlchemyNft): string {
  if (!nft.tokenUri) return "";
  return typeof nft.tokenUri === "string" ? nft.tokenUri : nft.tokenUri.raw || "";
}

function imageOf(nft: AlchemyNft): string {
  const image = nft.image ?? {};
  return (
    image.thumbnailUrl ||
    image.cachedUrl ||
    image.pngUrl ||
    gateway(image.originalUrl || nft.raw?.metadata?.image || "")
  );
}

async function chainUris(items: { collection: `0x${string}`; tokenId: string }[]): Promise<Map<string, string>> {
  const found = new Map<string, string>();
  for (let i = 0; i < items.length; i += 40) {
    const chunk = items.slice(i, i + 40);
    const rows = await publicClient.multicall({
      allowFailure: true,
      contracts: chunk.map((item) => ({
        address: item.collection,
        abi: tokenUriAbi,
        functionName: "tokenURI" as const,
        args: [BigInt(item.tokenId)] as const,
      })),
    });
    chunk.forEach((item, index) => {
      const row = rows[index];
      if (row?.status === "success" && row.result) found.set(`${item.collection.toLowerCase()}:${item.tokenId}`, row.result);
    });
  }
  return found;
}

async function metadataAt(uri: string): Promise<{ image: string; name: string; description: string } | null> {
  for (const url of gatewayList(uri)) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(8_000) });
      if (!res.ok) continue;
      const meta = (await res.json()) as { image?: string; name?: string; description?: string };
      const image = meta.image ? gateway(meta.image) : "";
      if (!image.startsWith("http")) continue;
      return { image, name: (meta.name || "").trim(), description: (meta.description || "").trim() };
    } catch {
      continue;
    }
  }
  return null;
}

function stillHidden(meta: { name?: string; description?: string } | null): boolean {
  const text = `${meta?.name || ""} ${meta?.description || ""}`.toLowerCase();
  return text.includes("unreveal") || text.includes("pre-reveal") || text.includes("prereveal") || text.includes("not revealed");
}

function looksHidden(url: string): boolean {
  const text = url.toLowerCase();
  return text.includes("unreveal") || text.includes("prereveal") || text.includes("pre-reveal") || text.includes("bafybeiegjcwkjcsxcl2ergs5uk72gby44ljmzn4xoi4mewxywu722mquey");
}

async function artFor(
  item: { collection: `0x${string}`; tokenId: string },
  uris: Map<string, string>,
): Promise<{ key: string; image: string; name: string }> {
  const key = `${item.collection.toLowerCase()}:${item.tokenId}`;
  const uri = uris.get(key) || "";
  let chain: { image: string; name: string; description: string } | null = null;
  if (uri) chain = await metadataAt(uri);
  let revealed = "";
  let revealedName = "";
  try {
    const url = new URL("https://monad-mainnet.g.alchemy.com/nft/v3/demo/getNFTMetadata");
    url.searchParams.set("contractAddress", item.collection);
    url.searchParams.set("tokenId", item.tokenId);
    const res = await fetch(url, { signal: AbortSignal.timeout(8_000) });
    if (res.ok) {
      const nft = (await res.json()) as AlchemyNft;
      revealed = imageOf(nft);
      revealedName = (nft.name || nft.raw?.metadata?.name || "").trim();
    }
  } catch {
    revealed = "";
  }
  if (revealed && (!chain?.image || stillHidden(chain) || looksHidden(chain.image))) {
    return { key, image: revealed, name: revealedName || chain?.name || "" };
  }
  if (chain?.image) return { key, image: chain.image, name: chain.name };
  return { key, image: revealed, name: revealedName };
}

async function freshArt(
  items: { collection: `0x${string}`; tokenId: string; image: string; name: string; staleUri: string }[],
): Promise<void> {
  let uris: Map<string, string>;
  try {
    uris = await chainUris(items);
  } catch {
    return;
  }
  const stale = items.filter((item) => {
    const uri = uris.get(`${item.collection.toLowerCase()}:${item.tokenId}`) || "";
    return uri && uri !== item.staleUri;
  });
  for (let i = 0; i < stale.length; i += 6) {
    const chunk = stale.slice(i, i + 6);
    await Promise.all(
      chunk.map(async (item) => {
        const uri = uris.get(`${item.collection.toLowerCase()}:${item.tokenId}`) || "";
        const meta = await metadataAt(uri);
        if (!meta || stillHidden(meta) || looksHidden(meta.image)) return;
        item.image = meta.image;
        if (meta.name) item.name = meta.name;
      }),
    );
  }
}

async function ownedPage(account: string, pageKey: string): Promise<{ nfts: AlchemyNft[]; pageKey: string }> {
  const url = new URL("https://monad-mainnet.g.alchemy.com/nft/v3/demo/getNFTsForOwner");
  url.searchParams.set("owner", account);
  url.searchParams.set("withMetadata", "true");
  url.searchParams.set("pageSize", "100");
  if (pageKey) url.searchParams.set("pageKey", pageKey);
  const res = await fetch(url, { signal: AbortSignal.timeout(12_000) });
  if (!res.ok) throw new Error("Couldn't load your NFTs.");
  const data = (await res.json()) as { ownedNfts?: AlchemyNft[]; pageKey?: string };
  return { nfts: data.ownedNfts ?? [], pageKey: data.pageKey ?? "" };
}

export const listWalletNfts = createServerFn({ method: "POST" })
  .inputValidator((input: { account: string }) => {
    const account = input.account.trim();
    if (!isAddress(account)) throw new Error("Connect a wallet.");
    return { account: getAddress(account) };
  })
  .handler(async ({ data }): Promise<WalletNft[]> => {
    const held: (WalletNft & { staleUri: string })[] = [];
    const seen = new Set<string>();
    let pageKey = "";
    do {
      const page = await ownedPage(data.account, pageKey);
      for (const nft of page.nfts) {
        const rawCollection = nft.contract?.address ?? "";
        const tokenId = tokenIdOf(String(nft.tokenId ?? ""));
        if (!tokenId || !isAddress(rawCollection)) continue;
        const collection = getAddress(rawCollection);
        const key = `${collection.toLowerCase()}:${tokenId}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const ownName = (nft.name || nft.raw?.metadata?.name || "").trim();
        const marked = ownName.match(/#(\d+)/);
        held.push({
          collection,
          tokenId,
          picture: marked?.[1] || tokenId,
          name: nft.contract?.name || ownName || "NFT",
          image: imageOf(nft),
          staleUri: alchemyUri(nft),
        });
        if (held.length >= CAP) break;
      }
      if (held.length >= CAP) break;
      pageKey = page.pageKey;
    } while (pageKey);
    let uris = new Map<string, string>();
    try {
      uris = await chainUris(held);
    } catch {
      uris = new Map();
    }
    for (const item of held) {
      const uri = uris.get(`${item.collection.toLowerCase()}:${item.tokenId}`) || "";
      if ((uri && uri !== item.staleUri) || looksHidden(item.image) || item.collection.toLowerCase() === "0xc96d31f8626c6d03fae5dcd3d61e3fb9f4a73763") item.pendingArt = true;
    }
    try {
      const pics = await pictureIds(held);
      for (const item of held) {
        const mapped = pics.get(`${item.collection.toLowerCase()}:${item.tokenId}`);
        item.picture = nameNumber(item.name) || mapped || item.tokenId;
      }
    } catch {
      // The token id stays on the card until the picture number can be read.
    }
    held.sort((a, b) => a.name.localeCompare(b.name) || (BigInt(a.tokenId) < BigInt(b.tokenId) ? -1 : 1));
    return held.map(({ staleUri: _stale, ...nft }) => nft);
  });

export const revealNftImages = createServerFn({ method: "POST" })
  .inputValidator((input: { items: { collection: string; tokenId: string }[] }) => {
    const seen = new Set<string>();
    const items: { collection: `0x${string}`; tokenId: string; name: string; image: string; staleUri: string }[] = [];
    for (const item of input.items ?? []) {
      const tokenId = tokenIdOf(String(item.tokenId ?? ""));
      const raw = String(item.collection ?? "").trim();
      if (!tokenId || !isAddress(raw)) continue;
      const collection = getAddress(raw);
      const key = `${collection.toLowerCase()}:${tokenId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      items.push({ collection, tokenId, name: "", image: "", staleUri: "" });
      if (items.length >= 40) break;
    }
    return { items };
  })
  .handler(async ({ data }) => {
    let uris = new Map<string, string>();
    try {
      uris = await chainUris(data.items);
    } catch {
      uris = new Map();
    }
    const rows = await Promise.all(data.items.map((item) => artFor(item, uris)));
    let pics = new Map<string, string>();
    try {
      pics = await pictureIds(data.items);
    } catch {
      pics = new Map();
    }
    return rows.filter((row) => row.image).map((row) => {
      const item = data.items.find((entry) => `${entry.collection.toLowerCase()}:${entry.tokenId}` === row.key);
      const tokenId = item?.tokenId ?? "";
      return {
        collection: item?.collection ?? data.items[0].collection,
        tokenId,
        name: row.name,
        image: row.image,
        picture: nameNumber(row.name) || pics.get(row.key) || tokenId,
      };
    });
  });

export const nftCardImages = createServerFn({ method: "POST" })
  .inputValidator((input: { items: { collection: string; tokenId: string }[] }) => {
    const seen = new Set<string>();
    const items: { collection: `0x${string}`; tokenId: string }[] = [];
    for (const item of input.items ?? []) {
      const tokenId = tokenIdOf(String(item.tokenId ?? ""));
      const raw = String(item.collection ?? "").trim();
      if (!tokenId || !isAddress(raw)) continue;
      const collection = getAddress(raw);
      const key = `${collection.toLowerCase()}:${tokenId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      items.push({ collection, tokenId });
      if (items.length >= 40) break;
    }
    return { items };
  })
  .handler(async ({ data }) => {
    let uris = new Map<string, string>();
    try {
      uris = await chainUris(data.items);
    } catch {
      uris = new Map();
    }
    const pending = await Promise.all(data.items.map((item) => artFor(item, uris)));
    return pending.map((row) => ({ ...row, picture: nameNumber(row.name) }));
  });

export const nftPictureNumbers = createServerFn({ method: "POST" })
  .inputValidator((input: { items: { collection: string; tokenId: string }[] }) => {
    const seen = new Set<string>();
    const items: { collection: `0x${string}`; tokenId: string }[] = [];
    for (const item of input.items ?? []) {
      const tokenId = tokenIdOf(String(item.tokenId ?? ""));
      const raw = String(item.collection ?? "").trim();
      if (!tokenId || !isAddress(raw)) continue;
      const collection = getAddress(raw);
      const key = `${collection.toLowerCase()}:${tokenId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      items.push({ collection, tokenId });
      if (items.length >= 40) break;
    }
    return { items };
  })
  .handler(async ({ data }) => {
    let pics = new Map<string, string>();
    try {
      pics = await pictureIds(data.items);
    } catch {
      pics = new Map();
    }
    return data.items.flatMap((item) => {
      const key = `${item.collection.toLowerCase()}:${item.tokenId}`;
      const picture = pics.get(key);
      return picture && picture !== item.tokenId ? [{ key, picture }] : [];
    });
  });

function pictureNumbers(name: string): number[] {
  const found: number[] = [];
  for (const match of name.matchAll(/#(\d+)|\b(\d+)\b/g)) {
    const raw = match[1] || match[2];
    if (!raw) continue;
    const value = Number(raw);
    if (Number.isInteger(value)) found.push(value);
  }
  return found;
}

async function alchemyMeta(collection: string, tokenId: string): Promise<{ name: string; image: string } | null> {
  try {
    const url = new URL("https://monad-mainnet.g.alchemy.com/nft/v3/demo/getNFTMetadata");
    url.searchParams.set("contractAddress", collection);
    url.searchParams.set("tokenId", tokenId);
    const res = await fetch(url, { signal: AbortSignal.timeout(8_000) });
    if (!res.ok) return null;
    const nft = (await res.json()) as AlchemyNft;
    const row = {
      collection: getAddress(collection),
      tokenId,
      name: (nft.name || nft.raw?.metadata?.name || nft.contract?.name || "").trim(),
      image: imageOf(nft),
      staleUri: alchemyUri(nft),
    };
    await freshArt([row]);
    if (!row.name && !row.image) return null;
    return { name: row.name, image: row.image };
  } catch {
    return null;
  }
}

export type ResolvedNft = {
  collection: `0x${string}`;
  tokenId: string;
  name: string;
  image: string;
  picture: string;
};

export const resolveNftOffer = createServerFn({ method: "POST" })
  .inputValidator((input: { collection: string; picture: string }) => {
    const raw = input.collection.trim();
    const picture = input.picture.trim();
    if (!isAddress(raw)) throw new Error("Paste a collection.");
    if (!/^\d+$/.test(picture)) throw new Error("Type the NFT number.");
    return { collection: getAddress(raw), picture };
  })
  .handler(async ({ data }): Promise<ResolvedNft> => {
    const picture = Number(data.picture);
    const ids = picture > 0 ? [data.picture, String(picture - 1)] : [data.picture];
    const metas = await Promise.all(ids.map((id) => alchemyMeta(data.collection, id)));
    let chosen = metas.findIndex((meta) => meta && pictureNumbers(meta.name).includes(picture));
    if (chosen < 0) {
      const typed = metas[0];
      const nums = typed ? pictureNumbers(typed.name) : [];
      if (typed?.image && (nums.length === 0 || nums.includes(picture))) chosen = 0;
    }
    const meta = chosen >= 0 ? metas[chosen] : null;
    if (!meta?.image) throw new Error("Can't see that NFT.");
    return {
      collection: data.collection,
      tokenId: ids[chosen] ?? data.picture,
      name: meta.name || "NFT",
      image: meta.image,
      picture: data.picture,
    };
  });

export const nftPictureData = createServerFn({ method: "POST" })
  .inputValidator((input: { url: string }) => {
    const url = input.url.trim();
    if (!url.startsWith("https://")) throw new Error("No image.");
    return { url };
  })
  .handler(async ({ data }) => {
    const res = await fetch(data.url, { signal: AbortSignal.timeout(8_000) });
    if (!res.ok) return "";
    const type = res.headers.get("content-type") ?? "image/png";
    if (!type.startsWith("image/")) return "";
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.byteLength > 8_000_000) return "";
    return `data:${type};base64,${Buffer.from(bytes).toString("base64")}`;
  });


