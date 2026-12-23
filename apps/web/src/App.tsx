import { CaseList } from './pages/CaseList.tsx';
import { CasePage } from './pages/CasePage.tsx';
import { HowItWorks } from './pages/HowItWorks.tsx';
import { LookUp } from './pages/LookUp.tsx';
import { OfferPage } from './pages/OfferPage.tsx';
import { OpenPage } from './pages/OpenPage.tsx';
import { Rehearse } from './pages/Rehearse.tsx';
import { Link, usePath } from './ui/router.tsx';

function Page({ path }: { path: string }) {
  const caseId = /^\/case\/([0-9a-f]{64})$/.exec(path)?.[1];
  if (caseId) return <CasePage key={caseId} id={caseId} />;
  switch (path) {
    case '/': return <LookUp />;
    case '/try': return <Rehearse />;
    case '/cases': return <CaseList />;
    case '/open': return <OpenPage />;
    case '/offer': return <OfferPage />;
    case '/how-it-works': return <HowItWorks />;
    default: return <main><h1>There is no page here</h1><p><Link to="/">Look up an address</Link></p></main>;
  }
}

export function App() {
  const path = usePath();
  return (
    <>
      <a className="skip" href="#content">Skip to content</a>
      <header>
        <Link to="/" className="brand"><img src="/icon.svg" alt="" width="28" height="28" />Thawdesk</Link>
        <nav aria-label="Main">
          <Link to="/" current={path === '/'}>Look up</Link>
          <Link to="/try" current={path === '/try'}>Try it</Link>
          <Link to="/cases" current={path === '/cases'}>Find a case</Link>
          <Link to="/how-it-works" current={path === '/how-it-works'}>How it works</Link>
        </nav>
      </header>
      <div id="content"><Page path={path} /></div>
      <footer>
        <p>Cases run on Stellar's test network. Looking up an address reads the live network. This site has no server. Test accounts you make here stay in your browser.</p>
      </footer>
    </>
  );
}
