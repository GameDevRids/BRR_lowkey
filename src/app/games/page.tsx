import { Dock } from "@/components/dock";
import { Header, Main } from "@/components/ui";
import { requireAccount } from "@/lib/account";

const GAMES = [
  ["This or that", "Pick sides and compare answers."],
  ["Two truths, one lie", "Spot the fib."],
  ["Campus bingo", "Fill the card together."],
] as const;

export default async function GamesPage() {
  await requireAccount("member");
  return (
    <>
      <Header />
      <Main>
        <h2 className="text-[28px]">Games are coming</h2>
        <p className="text-mute">Planned ice breakers to play with a match.</p>
        {GAMES.map(([title, text]) => (
          <div key={title} className="box">
            <h3 className="text-lg">{title}</h3>
            <p>{text}</p>
            <span className="text-[13px] text-mute">Coming later</span>
          </div>
        ))}
      </Main>
      <Dock current="/games" />
    </>
  );
}
