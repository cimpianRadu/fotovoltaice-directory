// Analytics helper - ready for Plausible/Umami integration
// Replace with actual analytics calls when setting up

type EventName =
  | 'filter_applied'
  | 'search_performed'
  | 'lead_form_opened'
  | 'lead_form_started'
  // Pașii formularului de cerere. `lead_step_completed` se trimite la trecerea
  // ÎNAINTE, o singură dată per pas per sesiune de completare: raportul dintre
  // pași arată unde pică omul, ceea ce `lead_form_submitted` singur nu spunea.
  | 'lead_step_completed'
  // Din 4 dec 2026, câte un nume de eveniment pe pas, trimis lângă
  // `lead_step_completed`: pâlnia Umami deosebește pașii doar prin numele
  // evenimentului. Plus prima atingere a unui câmp de contact (`field`) și
  // validările eșuate (`step`, `field`, `sursa` browser/server).
  // Vezi docs/PALNIE_FORMULARE.md și scripts/lead-funnel.mjs.
  | 'lead_step_proiect'
  | 'lead_step_zona'
  | 'lead_step_contact'
  | 'lead_step_lucrare'
  | 'lead_step_plan'
  | 'lead_step_detalii'
  | 'lead_step_poze'
  | 'lead_step_extra'
  | 'lead_contact_started'
  // „Nu cumva nume@gmail.com?” sub câmpul de email (14 dec 2026); `loc`: portal,
  // cont sau cerere. Adresa nu pleacă niciodată cu evenimentul.
  | 'email_typo_suggested'
  | 'email_typo_accepted'
  | 'lead_step_error'
  | 'lead_step_back'
  | 'lead_form_submitted'
  // Pasul pozelor, înaintea trimiterii (11 nov 2026): `actiune` cu_poze /
  // fara_poze, `poze` câte, `detalii` câte din cele 4 opționale.
  | 'lead_poze_pas'
  // Îmbogățirea de după trimitere — cererea e deja salvată, evenimentul măsoară
  // doar cât din detaliile opționale acceptă omul să completeze (`fields`).
  | 'lead_enrich_submitted'
  // Ce vrea să rezolve, de la pasul 5 (17 sept 2026), slugurile cu virgulă.
  | 'lead_scop'
  | 'lead_claim_opened'
  // Clic pe miniatura pozelor de pe card; deschide același formular (28 oct 2026).
  | 'lead_photo_teaser_click'
  | 'cont_cta_click'
  | 'lead_claim_submitted'
  // Urmărirea unei cereri pe care clientul se informează (14 sept 2026).
  | 'lead_watch_opened'
  | 'lead_watch_submitted'
  | 'listing_form_submitted'
  // Bifa „Vreau și oferta de Partener Premium" din /listeaza-firma, la fiecare
  // apăsare (26 nov 2026): `bifat` da/nu, `judet`, `vizualizari_judet` afișate atunci.
  | 'premium_bifa'
  | 'waitlist_signup'
  // Înscriere la alerta „se deschide Casa Verde Baterii" din ghidurile CVB;
  // props: sursa (ghidul), capacitate (dorită sau 'nespecificat')
  | 'cvb_alert_signup'
  | 'company_contact_clicked'
  | 'external_link_clicked'
  | 'case_study_installer_clicked'
  | 'segment_selected'
  | 'hero_search_select'
  | 'hero_pill_click'
  // Cardurile de tip proiect din heroul homepage-ului (10 sept 2026). Ele au
  // luat locul celor două „uși", care în 30 de zile au dat 27 de clickuri și
  // zero cereri atribuite homepage-ului. `tip` spune ce a ales omul, deci se
  // poate vedea și dacă rândul comercial merită să rămână în hero.
  | 'home_hero_project_pick'
  // Banda „Ești instalator?" care duce la /pentru-instalatori. Pagina aia a
  // primit 3 vizualizări în 30 de zile fiindcă nu o găsea nimeni din homepage.
  | 'pentru_instalatori_click'
  | 'cere_oferta_click'
  // Butonul din blocul „Pentru firme" de pe homepage. Secțiunea a fost urcată la
  // ~20% din pagină pe 25 aug 2026 tocmai ca să fie văzută, dar până acum nu avea
  // cum să se vadă dacă e și apăsată. `to` reține unde ducea la momentul apăsării,
  // fiindcă ținta se mută pe /finantare/firme când pagina aia intră live.
  | 'finantare_cta_click'
  // Puntea de pe ecranul de confirmare al revendicării/urmăririi spre cont
  // (14 sept 2026). `source` = revendicare | urmarire, `state` = anonim (n-are
  // cont, linkul duce la login cu emailul precompletat) | logat / logat_alerte.
  | 'portal_cta_click'
  | 'portal_login_requested'
  | 'portal_login_completed'
  | 'portal_note_added'
  | 'portal_status_set'
  | 'portal_filter_applied'
  // Rândul cererii deschis pentru detalii, și clicul pe o cerere recomandată
  // (3 nov 2026). Statusul și nota au `sursa` = de_actualizat | lista, ca să se
  // vadă dacă firmele chiar răspund la „mai lucrezi la ea?”.
  | 'portal_row_opened'
  // Bara de jos a firmei, pe telefon: ce tab a atins.
  | 'portal_tab'
  | 'portal_oferta_deschisa'
  | 'portal_recommended_click'
  | 'portal_claim_released'
  // Locul lucrării (6 nov 2026): clientul salvează adresa/GPS (`sursa` =
  // confirmare | cont), firma deschide harta pe satelit din rând.
  | 'lead_locatie_salvata'
  | 'portal_harta_deschisa'
  | 'portal_alerts_saved'
  | 'portal_email_added'
  | 'portal_email_removed'
  | 'portal_reserved_taken'
  // Modalul cu noutățile platformei (26 oct 2026), din meniu sau din portal:
  // `sursa` = de unde, `noi` = câte erau nevăzute la deschidere, `data` =
  // intrarea pe al cărei link a dat firma.
  | 'noutati_open'
  | 'noutati_click'
  // Butonul flotant care duce la calculatorul de baterii. `source` separă
  // varianta de desktop de cea de mobil, ca să se vadă care dintre ele produce.
  | 'battery_fab_click'
  // Asistentul de după cerere (pilot 12 nov 2026). `sursa` = confirmare | cont.
  // Deschis = cardul s-a arătat; început = primul mesaj; gata = „Am terminat”.
  // La firme: nota pe rezumat și oprirea/pornirea lui din portal.
  | 'asistent_deschis'
  | 'asistent_bula'
  | 'asistent_inceput'
  | 'asistent_mesaj'
  | 'asistent_gata'
  // Clientul notează Watt AI după încheiere (din 13 nov 2026).
  | 'asistent_nota_client'
  | 'asistent_refuzat'
  // Watt AI pentru firmele logate (19 nov 2026): bula deschisă și mesajele trimise.
  | 'watt_firme_deschis'
  | 'watt_firme_mesaj'
  | 'rezumat_ai_deschis'
  | 'rezumat_ai_nota'
  | 'rezumat_ai_setare'
  // Raportul de prosumator (8 dec 2026), /raport-prosumator. Câte un nume pe
  // pas, ca pâlnia Umami să-i deosebească (vezi docs/PALNIE_RAPORT_PROSUMATOR.md):
  // sistem → contact (= trimis, locul rezervat) → fișiere → detalii.
  // `raport_cta_click` vine din ghiduri, cu `sursa` = slug-ul ghidului.
  | 'raport_cta_click'
  | 'raport_form_started'
  | 'raport_step_sistem'
  | 'raport_contact_started'
  | 'raport_step_error'
  | 'raport_form_submitted'
  | 'raport_fisier_incarcat'
  | 'raport_step_fisiere'
  | 'raport_step_detalii';

type EventProps = Record<string, string | number | boolean>;

export function trackEvent(name: EventName, props?: EventProps) {
  if (typeof window !== 'undefined') {
    const w = window as unknown as {
      umami?: { track?: (name: string, data?: EventProps) => void };
      plausible?: (name: string, opts?: { props: EventProps }) => void;
    };
    // Umami (the analytics the site actually loads — see app/layout.tsx)
    w.umami?.track?.(name, props);
    // Plausible (kept in case it's ever added)
    if (typeof w.plausible === 'function') {
      w.plausible(name, props ? { props } : undefined);
    }
  }

  // Debug logging in development
  if (process.env.NODE_ENV === 'development') {
    console.log(`[Analytics] ${name}`, props);
  }
}

export function trackPageView(url: string) {
  if (typeof window !== 'undefined' && 'plausible' in window) {
    (window as unknown as { plausible: (name: string, opts?: { u: string }) => void }).plausible('pageview', { u: url });
  }
}
