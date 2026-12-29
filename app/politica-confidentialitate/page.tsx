import type { Metadata } from 'next';
import Breadcrumbs from '@/components/seo/Breadcrumbs';

export const metadata: Metadata = {
  title: 'Politica de Confidențialitate',
  description:
    'Politica de confidențialitate a site-ului instalatori-fotovoltaice.ro. Cum colectăm, folosim și protejăm datele dumneavoastră personale conform GDPR.',
  alternates: { canonical: '/politica-confidentialitate' },
};

export default function PoliticaConfidentialitate() {
  return (
    <div className="max-w-3xl mx-auto px-4 py-6">
      <Breadcrumbs items={[{ label: 'Politica de Confidențialitate' }]} />

      <article className="mt-6 prose prose-gray max-w-none">
        <h1>Politica de Confidențialitate</h1>
        <p className="text-sm text-gray-500">Ultima actualizare: 29 decembrie 2026</p>

        <p>
          Instalatori Fotovoltaice România (&quot;noi&quot;, &quot;site-ul&quot;) operează site-ul{' '}
          <strong>instalatori-fotovoltaice.ro</strong>. Această politică descrie modul în care colectăm,
          folosim și protejăm datele dumneavoastră personale, în conformitate cu Regulamentul General
          privind Protecția Datelor (GDPR - Regulamentul UE 2016/679).
        </p>

        <h2>1. Date pe care le colectăm</h2>
        <h3>Date furnizate de dumneavoastră</h3>
        <ul>
          <li>
            <strong>Formularul &quot;Cere Ofertă&quot;:</strong> nume, email, telefon, descrierea proiectului,
            locație (județ, localitate) și adresa montajului (scrisă de dumneavoastră sau luată din
            locația dispozitivului, doar dacă apăsați butonul și o permiteți). Opțional, în formular
            sau din contul de client: poze cu acoperișul și tabloul electric. Pozele și adresa le
            vede doar firma care preia cererea, ca să vă facă oferta; nu apar pe site. Adresa o
            puteți modifica sau șterge oricând din contul de client
          </li>
          <li>
            <strong>Formularul &quot;Listează-ți Firma&quot;:</strong> numele firmei, CUI, date de contact,
            informații despre servicii
          </li>
          <li>
            <strong>Acordurile firmelor de instalare</strong> (termenii și grila de comision, bifate
            în portal sau la revendicarea unei cereri): adresa de email care a bifat, versiunea
            acceptată, data și ora, adresa IP și browserul. Le păstrăm ca dovadă a acordului
          </li>
          <li>
            <strong>Watt AI pentru firme:</strong> mesajele scrise de persoanele din firmele logate
            și răspunsurile asistentului
          </li>
          <li>
            <strong>Raportul de prosumator:</strong> adresa de email, puterea sistemului, județul și
            localitatea, iar opțional data montajului, costul și firma care l-a montat. Pentru raport
            încărcați factura de energie (care conține numele, adresa locului de consum și consumul)
            și, opțional, capturi din aplicația invertorului. Le folosim doar ca să vă facem și să vă
            trimitem raportul; nu le transmitem firmelor de instalare
          </li>
          <li>
            <strong>Newsletter / Waitlist:</strong> adresa de email
          </li>
          <li>
            <strong>Formularul de feedback după o lucrare semnată</strong> (deschis doar cu un link
            trimis de noi): răspunsurile la întrebări, părerea scrisă și opțiunea de publicare aleasă
          </li>
          <li>
            <strong>Contul de client:</strong> pe baza emailului din cerere vă creăm automat un cont
            fără parolă, din care vedeți ce s-a întâmplat cu cererea. Păstrăm data primei intrări și a
            ultimei vizite, ce ne spuneți despre fiecare firmă (dacă v-a sunat, dacă ați primit ofertă,
            dacă ați semnat), notițele pe care le scrieți despre o firmă și ofertele trimise de firme
            prin platformă. Notițele sunt text liber: le citim doar noi, firma nu le vede, iar
            dumneavoastră le puteți șterge oricând din pagina cererii. Mesajul pe care îl scrieți despre
            o ofertă primită prin platformă ajunge la firma care a trimis-o și îl putem citi și noi;
            firma vede și când și de câte ori ați deschis oferta. Îl puteți șterge oricând din pagina cererii
          </li>
        </ul>

        <h3>Date colectate automat</h3>
        <ul>
          <li>Date anonime de navigare (pagini vizitate, durata sesiunii) prin analytics fără cookies</li>
          <li>
            Apăsările firmelor pe cererile din pagina de cereri: le numărăm cu un cod calculat din
            adresa IP, browser și dată, care se schimbă zilnic și nu permite identificarea persoanei
          </li>
          <li>
            Deschiderea emailurilor cu cereri trimise firmelor: aceste emailuri conțin o imagine de
            1×1 pixeli de pe site-ul nostru, iar când se încarcă notăm data și ora deschiderii și
            aplicația de email care a cerut-o. Imaginea nu se încarcă dacă aplicația de email blochează
            imaginile. Emailurile trimise clienților nu conțin această imagine
          </li>
          <li>
            Apăsarea linkului spre cerere din emailurile trimise firmelor: linkul trece printr-o adresă a
            site-ului nostru, unde notăm data și ora apăsării, apoi deschide pagina cu cereri
          </li>
          <li>Nu folosim cookie-uri de tracking sau publicitate</li>
        </ul>

        <h2>2. Scopul prelucrării datelor</h2>
        <ul>
          <li>
            Transmiterea cererilor de ofertă către firmele de instalare relevante, pentru ca acestea să
            vă contacteze cu oferte
          </li>
          <li>
            Transmiterea cererilor în care ați indicat că doriți finanțare, credit sau un program de
            sprijin, ori că nu ați decis încă, către un partener de finanțare, pentru ca acesta să vă
            contacteze cu opțiuni
          </li>
          <li>
            Să vă arătăm stadiul cererii în contul de client și să verificăm, din răspunsurile și
            notițele dumneavoastră, dacă firmele care au preluat-o v-au contactat
          </li>
          <li>Procesarea cererilor de listare a firmelor pe platformă</li>
          <li>
            Realizarea raportului de prosumator cerut de dumneavoastră și trimiterea lui pe email
          </li>
          <li>Trimiterea de comunicări solicitate (newsletter)</li>
          <li>Îmbunătățirea funcționalității site-ului</li>
          <li>
            Publicarea de testimoniale și studii de caz, numai cu acordul explicit dat în formularul
            de feedback și în forma aleasă acolo (cu sau fără nume); detalii în{' '}
            <a href="/termeni-conditii#testimoniale">Termeni și condiții</a>
          </li>
        </ul>

        <h2>3. Temeiul legal al prelucrării</h2>
        <ul>
          <li>
            <strong>Consimțământ</strong> (art. 6 alin. 1 lit. a GDPR): pentru trimiterea formularelor și
            abonarea la newsletter
          </li>
          <li>
            <strong>Executarea unui serviciu cerut</strong> (art. 6 alin. 1 lit. b GDPR): pentru
            raportul de prosumator, din momentul în care îl cereți
          </li>
          <li>
            <strong>Interes legitim</strong> (art. 6 alin. 1 lit. f GDPR): pentru analytics anonim și
            îmbunătățirea site-ului
          </li>
        </ul>

        <h2>4. Partajarea datelor cu firmele de instalare</h2>
        <p>
          Datele din formularul &quot;Cere Ofertă&quot; sunt transmise firmelor de instalare din platforma
          noastră care acoperă zona și tipul proiectului dumneavoastră, cu unicul scop de a vă contacta cu
          oferte pentru cererea trimisă. Transmiterea către aceste firme se poate realiza și în baza unui
          acord comercial între platformă și firmele respective.
        </p>
        <p>
          După primirea cererii, fiecare firmă de instalare prelucrează datele dumneavoastră în calitate de
          operator independent, exclusiv pentru a vă contacta în legătură cu cererea de ofertă.
        </p>

        <h3>Parteneri de finanțare</h3>
        <p>
          Dacă în formular ați indicat că doriți finanțare sau credit, că investiția s-ar face
          printr-un program (Casa Verde, AFM, Electric Up sau altul) ori că nu ați decis încă modul
          de finanțare, cererea poate fi transmisă și unui partener de finanțare sau asigurare cu
          care colaborăm, în același scop: să vă contacteze cu opțiuni pentru proiectul
          dumneavoastră. Partenerul prelucrează datele tot ca operator independent.
        </p>
        <p>
          Cererile în care ați indicat că investiția se face din fonduri proprii{' '}
          <strong>nu se transmit</strong> acestor parteneri. În afara firmelor de instalare și a
          partenerilor de finanțare descriși mai sus, nu transmitem datele dumneavoastră către alte
          categorii de destinatari (agenții de marketing, brokeri de date) și nu le folosim în alte
          scopuri decât cele descrise în această politică.
        </p>

        <h2>5. Furnizori de servicii (persoane împuternicite)</h2>
        <p>
          Pentru operarea site-ului folosim furnizori care pot prelucra date în numele nostru, strict
          conform instrucțiunilor noastre:
        </p>
        <ul>
          <li><strong>Google (Google Workspace):</strong> stocarea cererilor și comunicare prin email</li>
          <li><strong>Resend:</strong> trimiterea notificărilor prin email</li>
          <li><strong>Vercel:</strong> găzduirea site-ului și, prin Vercel Blob, pozele adăugate la cerere (accesibile doar firmei care o preia) și fișierele ofertelor trimise de firme (accesibile doar clientului cererii), precum și facturile și capturile încărcate pentru raportul de prosumator (accesibile doar nouă)</li>
          <li><strong>Neon:</strong> baza de date a contului de client, adresa montajului și cererile de raport de prosumator, găzduită în Frankfurt (UE)</li>
          <li><strong>Umami:</strong> analytics fără cookie-uri, pe date agregate</li>
          <li>
            <strong>Anthropic:</strong> Watt AI, asistentul de după trimiterea cererii, opțional. Primește detaliile tehnice ale cererii (fără nume, telefon sau email) și mesajele pe care
            i le scrieți, ca să vă răspundă. Ce confirmați în conversație intră în cerere și îl văd firmele de
            instalare.
          </li>
          <li>
            <strong>Anthropic, pentru Watt AI pentru firme:</strong> primește mesajele firmei logate și
            datele cererilor ei de care are nevoie ca să răspundă, fără datele de contact ale clienților
          </li>
        </ul>
        <p>
          Unii dintre acești furnizori pot prelucra date în afara Uniunii Europene (în special în SUA).
          Astfel de transferuri se realizează în baza unor garanții adecvate conform art. 44-49 GDPR
          (Decizia de adecvare UE-SUA / EU-US Data Privacy Framework sau clauze contractuale standard).
        </p>

        <h2>6. Durata stocării</h2>
        <ul>
          <li>Cererile de ofertă, împreună cu pozele adăugate: 12 luni de la trimitere</li>
          <li>
            Raportul de prosumator: factura și capturile se șterg la 30 de zile după ce vă trimitem
            raportul (sau la 60 de zile de la cerere, dacă raportul nu s-a mai făcut). Emailul și datele
            sistemului: 12 luni de la cerere, sau până cereți ștergerea
          </li>
          <li>Adresa montajului: cât e păstrată cererea, sau până o ștergeți din contul de client</li>
          <li>Conversația cu asistentul AI și ce ați confirmat în ea: cât e păstrată cererea</li>
          <li>
            Contul de client, răspunsurile și notițele despre firme și ofertele: cât timp e păstrată
            cererea, sau până cereți ștergerea din cont
          </li>
          <li>Datele firmelor listate: pe durata listării + 6 luni</li>
          <li>
            Acordurile firmelor: cât timp firma lucrează cu platforma, plus termenul legal de
            prescripție pentru facturile de comision (3 ani de la ultima lucrare confirmată)
          </li>
          <li>Conversațiile firmelor cu Watt AI: cât timp firma are cont, sau până cere ștergerea</li>
          <li>Email-uri newsletter: până la dezabonare</li>
        </ul>

        <h2>7. Drepturile dumneavoastră (GDPR)</h2>
        <p>Aveți dreptul la:</p>
        <ul>
          <li><strong>Acces</strong>: să solicitați o copie a datelor dumneavoastră</li>
          <li><strong>Rectificare</strong>: să corectați datele inexacte</li>
          <li><strong>Ștergere</strong>: să solicitați ștergerea datelor</li>
          <li><strong>Restricționare</strong>: să limitați prelucrarea datelor</li>
          <li><strong>Portabilitate</strong>: să primiți datele într-un format structurat</li>
          <li><strong>Opoziție</strong>: să vă opuneți prelucrării</li>
          <li>
            <strong>Retragerea consimțământului</strong>: oricând, fără a afecta legalitatea prelucrării
            anterioare
          </li>
        </ul>
        <p>
          Pentru exercitarea acestor drepturi, ne puteți contacta la{' '}
          <a href="mailto:contact@instalatori-fotovoltaice.ro">contact@instalatori-fotovoltaice.ro</a>.
          Aveți de asemenea dreptul de a depune o plângere la Autoritatea Națională de Supraveghere a
          Prelucrării Datelor cu Caracter Personal (ANSPDCP,{' '}
          <a href="https://www.dataprotection.ro" target="_blank" rel="noopener noreferrer">
            dataprotection.ro
          </a>
          ).
        </p>

        <h2>8. Securitatea datelor</h2>
        <p>
          Implementăm măsuri tehnice și organizatorice adecvate pentru protecția datelor: conexiune
          criptată (HTTPS), acces restricționat la datele stocate, și proceduri de backup.
        </p>

        <h2>9. Modificări ale politicii</h2>
        <p>
          Ne rezervăm dreptul de a actualiza această politică. Orice modificare va fi publicată pe
          această pagină cu data actualizării.
        </p>
      </article>
    </div>
  );
}
