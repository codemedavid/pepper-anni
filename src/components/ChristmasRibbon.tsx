import { useState } from 'react';
import { Pause, Play, Snowflake } from 'lucide-react';
import { useLocation } from 'react-router-dom';

export default function ChristmasRibbon() {
  const { pathname } = useLocation();
  const [paused, setPaused] = useState(false);
  const storefront = !pathname.startsWith('/admin');

  return (
    <>
      <div className="christmas-ribbon">
        <Snowflake size={18} aria-hidden />
        Merry Christmas from PepperAnni
        {storefront ? (
          <button
            className="motion-reduce:hidden p-2 rounded-full hover:bg-white/20"
            aria-label={paused ? 'Resume snowfall' : 'Pause snowfall'}
            onClick={() => setPaused(!paused)}
          >
            {paused ? <Play size={16} /> : <Pause size={16} />}
          </button>
        ) : <Snowflake size={18} aria-hidden />}
      </div>
      {storefront && !paused && <div aria-hidden className="snowfall" />}
    </>
  );
}
