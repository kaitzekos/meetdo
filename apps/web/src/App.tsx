import { lazy, Suspense } from 'react';
import { BrowserRouter, Link, Route, Routes } from 'react-router';
import { Message } from './components/Message';

// One chunk per screen: a phone joining an event never downloads the dashboard, charts or presenter code.
const Home = lazy(() => import('./routes/Home').then((m) => ({ default: m.Home })));
const Audience = lazy(() => import('./routes/Audience').then((m) => ({ default: m.Audience })));
const Present = lazy(() => import('./routes/Present').then((m) => ({ default: m.Present })));
const Overlay = lazy(() => import('./routes/Overlay').then((m) => ({ default: m.Overlay })));
const Admin = lazy(() => import('./routes/Admin').then((m) => ({ default: m.Admin })));

function NotFound() {
  return (
    <Message title="Nothing printed here">
      <p className="text-lg">That page does not exist.</p>
      <Link to="/" className="btn self-start">
        Go to the start page
      </Link>
    </Message>
  );
}

export function App() {
  return (
    <BrowserRouter>
      {/* No spinner: chunks are small and usually cached, so a blank frame is less noisy than a flash. */}
      <Suspense fallback={null}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/e/:code" element={<Audience />} />
          <Route path="/e/:code/present" element={<Present />} />
          <Route path="/e/:code/overlay/:roundId" element={<Overlay />} />
          <Route path="/admin/:eventId" element={<Admin />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}
