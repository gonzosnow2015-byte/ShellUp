import { createServerFn } from "@tanstack/react-start";
import { isAddress } from "viem";

// nad.fun knows the picture for tokens launched there. A miss is final. A network
// failure is left out so the card can ask again instead of showing the fallback.
export const tokenImages = createServerFn({ method: "POST" })
  .inputValidator((input: { tokens: string[] }) => {
    const tokens = [...new Set(input.tokens.map((token) => token.toLowerCase()))].filter((token) => isAddress(token)).slice(0, 24);
    return { tokens };
  })
  .handler(async ({ data }): Promise<Record<string, string | null>> => {
    const out: Record<string, string | null> = {};
    await Promise.all(
      data.tokens.map(async (token) => {
        try {
          const res = await fetch(`https://api.nad.fun/token/${token}`, { signal: AbortSignal.timeout(8000) });
          if (res.status === 404) {
            out[token] = null;
            return;
          }
          if (!res.ok) return;
          const body = (await res.json()) as { token_info?: { image_uri?: unknown } };
          const uri = body.token_info?.image_uri;
          out[token] = typeof uri === "string" && uri.startsWith("https://") ? uri : null;
        } catch {
          // Leave it unset. The board will try this token again.
        }
      }),
    );
    return out;
  });
