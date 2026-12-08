import Navbar from './components/Navbar';
import UserProfile from './components/UserProfile';
import FinderPage from './pages/FinderPage';
import MatchesPage from './pages/MatchesPage';
import CatalogPage from './pages/CatalogPage';
import CourseDetailPage from './pages/CourseDetailPage';
import PlanPage from './pages/PlanPage';
import LoginPage from './pages/LoginPage';
import {AppStateProvider, useAppState} from './state/AppState';
import {ErrorBox, Loading} from './components/ui';
import {Link, useRoute} from './lib/router';
import {CURRENT_SEMESTER, DEMO} from './config';

function Page({route}) {
    switch (route.name) {
        case 'finder':
            return <FinderPage/>;
        case 'matches':
            return <MatchesPage/>;
        case 'catalog':
            return <CatalogPage/>;
        case 'course':
            return <CourseDetailPage key={route.params.id} courseId={route.params.id}/>;
        case 'plan':
            return <PlanPage/>;
        case 'profile':
            return <UserProfile/>;
        default:
            return <NotFound/>;
    }
}

function NotFound() {
    return (
        <div className="not-found">
            <h1 className="page-title">Page not found</h1>
            <Link to="/" className="link">Go to the start page</Link>
        </div>
    );
}

function DemoBanner() {
    const {resetDemo} = useAppState();
    return (
        <div className="notice-bar">
            <div className="container">
                <span>Demo mode · invented courses and a sample student, not real TUM data ·</span>
                <button type="button" onClick={resetDemo} className="link">Reset demo</button>
            </div>
        </div>
    );
}

function SaveErrorBanner() {
    const {saveError, retrySave} = useAppState();
    if (!saveError) return null;
    return (
        <div className="notice-bar notice-bar--error" role="alert">
            <div className="container">
                <span><strong>Your last changes aren't saved.</strong> {saveError.message} ·</span>
                <button type="button" onClick={retrySave} className="link">Try again</button>
            </div>
        </div>
    );
}

function Content({route}) {
    const {load, reload} = useAppState();
    if (load.status === 'loading') return <Loading label="Loading your profile…"/>;
    if (load.status === 'error') return <ErrorBox error={load.error} onRetry={reload}/>;
    if (load.status === 'signedOut') return <LoginPage/>;
    return <Page route={route}/>;
}

function Footer() {
    return (
        <footer className="site-footer">
            <div className="container">
                <div className="site-footer__inner">
                    <span>Course Compass · Data-informed curriculum planning for TU Munich</span>
                    <span>{CURRENT_SEMESTER.label}</span>
                </div>
            </div>
        </footer>
    );
}

export default function App() {
    const route = useRoute();
    return (
        <AppStateProvider>
            <div className="app">
                {DEMO && <DemoBanner/>}
                <SaveErrorBanner/>
                <Navbar route={route}/>
                <main className="page container">
                    <Content route={route}/>
                </main>
                <Footer/>
            </div>
        </AppStateProvider>
    );
}
