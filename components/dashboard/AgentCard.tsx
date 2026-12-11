import AgentExamples from "@/components/dashboard/AgentExamples";
import CopyButton from "@/components/dashboard/CopyButton";

/** Visas på startsidan för bolag som en admin öppnat AI-assistenter för. Spaning och teamets siffror föreslås bara för den som har dem. */
export default function AgentCard({ url, scan, owner }: { url: string; scan: boolean; owner: boolean }) {
  // Blandade, så att varje omgång om tre visar olika saker.
  const examples = [
    "Vad ska jag göra i dag?",
    "Gör en lista med 20 företag i Uppsala att ringa.",
    "Förbered mig inför samtalet med det här företaget.",
    ...(scan ? ["Skanna det här företaget."] : []),
    "Hitta företag med gammal webbplats som vi inte har ringt.",
    "Jag pratade med Anna, ring tillbaka torsdag kl 10.",
    ...(owner ? ["Hur gick det för teamet förra veckan?"] : []),
    "Vilka företag är nya i listorna?",
    "Lägg en anteckning: de vill ha en offert i januari.",
    "Vilka återringningar och möten har jag den här veckan?",
    ...(scan ? ["Vem har byggt deras webbplats?"] : []),
  ];
  return (
    <div className="rounded-3xl bg-white p-6">
      <h2 className="mb-2 text-[18px] font-semibold text-ink">Koppla din AI-assistent</h2>
      <p className="mb-4 text-[13px] text-gray-600">Låt Claude eller en annan AI-app förbereda samtal, hitta företag att ringa och logga hur det gick.</p>
      <p className="mb-2 select-all break-all rounded-xl border border-gray-200 bg-canvas px-4 py-3 text-[13px] text-gray-700">{url}</p>
      <CopyButton text={url} label="Kopiera adressen" />
      <ol className="mt-4 list-decimal space-y-1 pl-4 text-[13px] text-gray-600">
        <li>Öppna inställningarna i din AI-app och lägg till en egen koppling (i Claude heter det Connectors).</li>
        <li>Klistra in adressen ovan.</li>
        <li>Logga in med ditt vanliga konto och välj Godkänn.</li>
      </ol>
      <AgentExamples examples={examples} />
      <p className="mt-4 text-[12px] text-gray-500">Det appen hämtar skickas till den AI-tjänst du valt. Den kan inte ändra listor eller teamet.</p>
    </div>
  );
}
