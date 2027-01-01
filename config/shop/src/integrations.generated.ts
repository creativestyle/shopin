// Written by npm run setup from config/shop/shopin.config.ts. Change the config and run setup instead.
import type { IntegrationPackage } from "@core/integration-kit";
import { integration as mockAuth } from "@integrations/mock-auth";
import { integration as mockBotProtection } from "@integrations/mock-bot-protection";
import { integration as mockCms } from "@integrations/mock-cms";
import { integration as mockCommerce } from "@integrations/mock-commerce";
import { integration as mockPsp } from "@integrations/mock-psp";

export { config } from "./config.generated";

// No demo: no request can choose its integrations
export const readSelection:
  | ((request: { headers: Record<string, unknown> }) => string | undefined)
  | undefined = undefined;

export const installed: {
  id: string;
  integration: IntegrationPackage<string>;
}[] = [
  { id: "mock", integration: mockAuth },
  { id: "mock", integration: mockBotProtection },
  { id: "mock", integration: mockCms },
  { id: "mock", integration: mockCommerce },
  { id: "mock", integration: mockPsp },
];
