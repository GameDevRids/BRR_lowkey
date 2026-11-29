import Link from "next/link";
import { Header, Main } from "@/components/ui";
import { PublicGrievanceForm, StatusForm } from "./forms";

// Details come from the environment so they can be filled in without a code
// change. Until a grievance officer is appointed, the page says so plainly.
function officer() {
  return {
    name: process.env.GRIEVANCE_OFFICER_NAME || "To be appointed before launch",
    email: process.env.GRIEVANCE_OFFICER_EMAIL || null,
    address: process.env.GRIEVANCE_OFFICER_ADDRESS || null,
  };
}

export default function GrievancePage() {
  const o = officer();
  return (
    <>
      <Header />
      <Main>
        <h2 className="text-[28px]">Grievance officer</h2>
        <div className="box">
          <span className="tag self-start">Draft, to be reviewed by a lawyer</span>
          <p>
            <b>{o.name}</b>
            {o.email ? (
              <>
                <br />
                <a className="underline" href={`mailto:${o.email}`}>
                  {o.email}
                </a>
              </>
            ) : null}
            {o.address ? (
              <>
                <br />
                {o.address}
              </>
            ) : null}
          </p>
          <p className="text-[13px] text-mute">
            We acknowledge complaints within 24 hours and resolve them within 7 days, or within 36 hours when you ask us to remove content. Complaints about intimate, nude or morphed images
            of you are acted on within 2 hours. Government and court orders are acted on within 3 hours. (Timelines to be verified against the
            current IT Rules before launch.)
          </p>
          <p className="text-[13px] text-mute">
            In danger? Call 112. Cyber crime: cybercrime.gov.in or 1930.
          </p>
        </div>
        <PublicGrievanceForm />
        <StatusForm />
        <Link className="btn" href="/">
          Back
        </Link>
      </Main>
    </>
  );
}
