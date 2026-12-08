import {Link} from '../lib/router';
import {hasRecommendationInputs, useAppState} from '../state/AppState';
import {initialsOf} from '../lib/format';
import {CURRENT_SEMESTER} from '../config';

const TABS = [
    {key: 'matches', to: '/matches', label: 'Matches', routes: ['finder', 'matches']},
    {key: 'catalog', to: '/courses', label: 'Catalog', routes: ['catalog', 'course']},
    {key: 'plan', to: '/plan', label: 'My plan', routes: ['plan']},
];

export default function Navbar({route}) {
    const {profile, plan, username, load, logOut} = useAppState();
    // Signed out: only the brand, no navigation
    const signedIn = load.status === 'ready';
    // no profile -> Matches opens the finder
    const tabTarget = (tab) => (tab.key === 'matches' && !hasRecommendationInputs(profile) ? '/' : tab.to);
    const isActive = (tab) => tab.routes.includes(route.name) || undefined;

    return (
        <header className="site-header">
            <div className="container">
                <div className="site-header__bar">
                    <Link to="/" className="brand">
                        Course Compass<span className="brand__suffix">for TU Munich</span>
                    </Link>

                    {signedIn && <nav className="main-nav" aria-label="Main">
                        {TABS.map((tab) => (
                            <Link key={tab.key} to={tabTarget(tab)} data-active={isActive(tab)}
                                  className="main-nav__link">
                                {tab.label}
                                {tab.key === 'plan' && plan.length > 0 && (
                                    <span className="main-nav__count"
                                          aria-label={`${plan.length} planned`}>{plan.length}</span>
                                )}
                            </Link>
                        ))}
                    </nav>}

                    {signedIn && <div className="header-meta">
                        <span className="header-meta__semester">{CURRENT_SEMESTER.short}</span>
                        <Link
                            to="/profile"
                            className="avatar"
                            title={username ? `Your profile (${username})` : 'Your profile'}
                        >
                            {initialsOf(profile, 'ME')}
                        </Link>
                        <button type="button" onClick={logOut} className="link header-meta__logout">Log out</button>
                    </div>}
                </div>
            </div>
        </header>
    );
}
