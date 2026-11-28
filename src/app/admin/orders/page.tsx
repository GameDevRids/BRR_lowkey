import { Header, Main } from "@/components/ui";
import { requireStaff } from "@/lib/session";
import { AdminNav } from "../ui";
import { OrderForm } from "./form";

export default async function OrdersPage() {
  const { role } = await requireStaff();
  return (
    <>
      <Header />
      <Main>
        <AdminNav isAdmin={role === "admin"} />
        <h2 className="text-[28px]">Log a takedown order</h2>
        <p className="text-[13px] text-mute">
          Government and court orders must be acted on within 3 hours of receipt (to be verified against the current IT Rules). Enter the time
          it was received, not the time you log it.
        </p>
        <OrderForm />
      </Main>
    </>
  );
}
