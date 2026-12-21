import Button from '@/components/ui/Button';

// Bannerul „cere ofertă" pus pe ghiduri, clasament, calculator, verificare-anre
// și studii de caz. Două schimbări față de varianta veche, ambele din aceleași
// cifre: pagina de formular primea 182 de afișări pe lună și scotea 29 de cereri.
//
// 1. Un singur buton principal. Înainte stăteau două, egale ca greutate, iar cel
//    de-al doilea („Vezi firme specializate") ducea în director, adică în afara
//    drumului care produce cereri. Acum e link discret.
// 2. Titlul și textul se pot suprascrie per pagină. Un om care tocmai a citit
//    despre bateriile Casa Verde nu are ce face cu „Cauți un instalator pentru
//    proiectul tău?", același text pe toate cele 50 de ghiduri.
//
// `sursa` ajunge în /cere-oferta?sursa=… și de acolo în coloana K din Sheet, ca
// să se poată spune în sfârșit care pagină produce cereri.
//
// `segment` pune `?segment=` în link, iar SegmentProvider îl preferă cookie-ului
// și îl salvează. Fără el, o pagină scrisă pentru firme ar trimite omul într-un
// formular pornit pe rezidențial, care e implicit peste tot.

interface InstallerCtaProps {
  specializare?: string;
  sursa?: string;
  segment?: 'comercial' | 'rezidential';
  title?: string;
  description?: string;
  ctaLabel?: string;
  /** Ghidurile scrise pentru firme trimit spre /pentru-instalatori, nu spre formularul clientului. */
  href?: string;
  /** Rândul mic de sub buton; când e dat, linkul spre director dispare. */
  footnote?: string;
}

export default function InstallerCta({
  specializare,
  sursa,
  segment,
  title = 'Cauți un instalator pentru proiectul tău?',
  description = 'Spuneți-ne ce aveți nevoie și primiți oferte gratuite de la mai mulți instalatori atestați ANRE din zona dumneavoastră.',
  ctaLabel = 'Cere oferte gratuit',
  href: customHref,
  footnote,
}: InstallerCtaProps) {
  const params = new URLSearchParams();
  if (segment) params.set('segment', segment);
  if (sursa) params.set('sursa', sursa);
  const query = params.toString();
  const href = customHref ?? (query ? `/cere-oferta?${query}` : '/cere-oferta');

  const firmeParams = new URLSearchParams();
  if (specializare) firmeParams.set('specializare', specializare);
  if (segment) firmeParams.set('segment', segment);
  const firmeQuery = firmeParams.toString();

  return (
    <div className="bg-primary/5 rounded-xl border border-primary/10 p-6 my-10 text-center">
      <h3 className="font-bold text-gray-900 mb-2">{title}</h3>
      <p className="text-sm text-gray-600 mb-5 max-w-xl mx-auto leading-relaxed">{description}</p>

      <Button href={href} variant="primary" size="lg">
        {ctaLabel}
      </Button>

      {footnote ? (
        <p className="mt-3 text-xs text-gray-500">{footnote}</p>
      ) : (
        <p className="mt-3 text-xs text-gray-500">
          Gratuit, fără obligații.{' '}
          <a
            href={`/firme${firmeQuery ? `?${firmeQuery}` : ''}`}
            className="underline hover:text-gray-700"
          >
            Sau vedeți direct firmele
          </a>
        </p>
      )}
    </div>
  );
}
