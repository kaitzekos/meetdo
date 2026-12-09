import { BrowserRouter, Link, Route, Routes } from 'react-router';
import { Admin } from './routes/Admin';
import { Audience, Message } from './routes/Audience';
import { Home } from './routes/Home';
import { Overlay } from './routes/Overlay';
import { Present } from './routes/Present';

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
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/e/:code" element={<Audience />} />
        <Route path="/e/:code/present" element={<Present />} />
        <Route path="/e/:code/overlay/:roundId" element={<Overlay />} />
        <Route path="/admin/:eventId" element={<Admin />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </BrowserRouter>
  );
}
