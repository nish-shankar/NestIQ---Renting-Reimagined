import Fastify from "fastify";
import cors from "@fastify/cors";
import {
  PriceCheckRequestSchema,
  type PriceCheckResponse,
} from "@nestiq/shared-types";
import { computePriceVerdict } from "./pricing.js";

const app = Fastify({ logger: true });

await app.register(cors, {
  origin: true,
  methods: ["GET", "POST", "OPTIONS"],
});

app.get("/health", async () => ({ ok: true }));

app.post("/api/price-check", async (request, reply) => {
  const parsed = PriceCheckRequestSchema.safeParse(request.body);
  if (!parsed.success) {
    return reply.code(400).send({
      error: "invalid_request",
      issues: parsed.error.issues,
    });
  }

  const result: PriceCheckResponse = computePriceVerdict(parsed.data);
  return reply.send(result);
});

const port = Number(process.env.PORT ?? 8787);
app.listen({ port, host: "0.0.0.0" }).catch((err) => {
  app.log.error(err);
  process.exit(1);
});
