import { ArrowRight, Award, FlaskConical, Shield, Snowflake, CandyCane } from 'lucide-react';

const trustItems = [
  { icon: Shield, label: 'Lab Verified' },
  { icon: Award, label: 'Research Grade' },
  { icon: FlaskConical, label: 'Expert Verified' },
  { icon: Snowflake, label: 'Cold-Chain Shipped' },
];

export default function Hero({ onShopAll }: { onShopAll: () => void }) {
  return (
    <section aria-labelledby="holiday-title">
      <div className="holiday-hero">
        <div className="holiday-copy">
          <div className="flex items-center gap-3 font-bold uppercase tracking-[.22em] text-xs sm:text-sm">
            <CandyCane className="text-brand-500" aria-hidden /> The Christmas Edit
          </div>
          <h1 id="holiday-title">A cooler kind<br />of <em>glow.</em></h1>
          <p className="font-medium text-sm sm:text-lg">Research peptides, shipped cold.</p>
          <div className="flex flex-wrap items-center gap-4 mt-5">
            <button onClick={onShopAll} className="btn-primary inline-flex items-center gap-3">
              Explore Peptides <ArrowRight size={18} aria-hidden />
            </button>
            <a href="/protocols" className="text-sm font-semibold underline underline-offset-4">View Protocols</a>
          </div>
        </div>
        <img src="/christmas-bunny.jpg" alt="" fetchPriority="high" />
      </div>
      <div className="grid grid-cols-2 md:grid-cols-4 max-w-6xl mx-auto gap-y-3 py-5 text-xs sm:text-sm font-semibold">
        {trustItems.map(({ icon: Icon, label }) => (
          <div key={label} className="flex items-center justify-center gap-2 even:border-l md:border-l first:border-0 border-brand-100">
            <Icon size={21} className="text-brand-500" aria-hidden />{label}
          </div>
        ))}
      </div>
    </section>
  );
}
