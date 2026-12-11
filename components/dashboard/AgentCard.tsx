import CopyField from "@/components/account/CopyField";

/** Visas på startsidan för bolag som en admin öppnat AI-assistenter för. */
export default function AgentCard({ url }: { url: string }) {
  return (
    <div className="rounded-3xl bg-white p-6">
      <h2 className="mb-2 text-[18px] font-semibold text-ink">Koppla din AI-assistent</h2>
      <p className="mb-4 text-[13px] text-gray-600">Låt Claude eller en annan AI-app förbereda samtal, hitta företag att ringa och logga hur det gick.</p>
      <CopyField value={url} label="Adress till Prospex för AI-appar" />
      <ol className="mt-4 list-decimal space-y-1 pl-4 text-[13px] text-gray-600">
        <li>Öppna inställningarna i din AI-app och lägg till en egen koppling (i Claude heter det Connectors).</li>
        <li>Klistra in adressen ovan.</li>
        <li>Logga in med ditt vanliga konto och välj Godkänn.</li>
      </ol>
      <p className="mt-4 text-[13px] font-medium text-ink">Prova att fråga</p>
      <ul className="mt-1 space-y-1 text-[13px] text-gray-600">
        <li>”Vad ska jag göra i dag?”</li>
        <li>”Förbered mig inför samtalet med det här företaget.”</li>
        <li>”Jag pratade med Anna, ring tillbaka torsdag kl 10.”</li>
      </ul>
      <p className="mt-4 text-[12px] text-gray-500">Det appen hämtar skickas till den AI-tjänst du valt. Den kan inte ändra listor eller teamet.</p>
    </div>
  );
}
