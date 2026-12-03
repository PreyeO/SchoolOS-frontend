// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";

import type { PaymentGateway } from "@/lib/payments/gateways";

import { GatewayPicker } from "./gateway-picker";

function Harness() {
  const [gateway, setGateway] = useState<PaymentGateway>("paystack");
  return <GatewayPicker value={gateway} onChange={setGateway} />;
}

describe("GatewayPicker", () => {
  // The payer now bears the gateway's charges, so the amount on its page is
  // above our total. Every checkout says so before sending them off.
  it("warns of the processing fee, naming the provider picked", async () => {
    const user = userEvent.setup();
    render(<Harness />);

    expect(screen.getByText(/processing fee from Paystack is added at checkout/)).toBeInTheDocument();

    await user.click(screen.getByRole("radio", { name: "Flutterwave" }));
    expect(screen.getByText(/processing fee from Flutterwave is added at checkout/)).toBeInTheDocument();
  });
});
