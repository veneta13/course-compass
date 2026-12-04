import {CalendarDays, Compass, Library, Sparkles} from 'lucide-react';
import {Link} from '../lib/router';
import {hasRecommendationInputs, useAppState} from '../state/AppState';
import {initialsOf} from '../lib/format';
import {CURRENT_SEMESTER} from '../config';

const TABS = [
    {key: 'matches', to: '/matches', label: 'Matches', icon: Sparkles, routes: ['finder', 'matches']},
    {key: 'catalog', to: '/courses', label: 'Catalog', icon: Library, routes: ['catalog', 'course']},
    {key: 'plan', to: '/plan', label: 'My plan', icon: CalendarDays, routes: ['plan']},
];

export default function Navbar({route}) {
    const {profile, plan, username} = useAppState();
    // no profile -> Matches opens the finder
    const tabTarget = (tab) => (tab.key === 'matches' && !hasRecommendationInputs(profile) ? '/' : tab.to);
    const isActive = (tab) => tab.routes.includes(route.name) || undefined;
    const showPlanCount = (tab) => tab.key === 'plan' && plan.length > 0;

    return (
        <>
            <header className="bg-white border-b border-slate-200/80 sticky top-0 z-30">
                <div className="page-container h-14 sm:h-16 flex items-center justify-between gap-4">
                    <Link to="/" className="flex items-center gap-2.5 sm:gap-3 select-none shrink-0">
                        <div
                            className="size-8 sm:size-9 rounded-xl bg-blue-600 flex items-center justify-center text-white shadow-sm shadow-blue-500/20">
                            <Compass className="size-5 stroke-[2.2]"/>
                        </div>
                        <div className="flex items-baseline gap-2">
                            <span className="font-bold text-slate-900 text-base sm:text-lg tracking-tight">Course Compass</span>
                            <span className="text-slate-400 text-sm hidden lg:inline">for TU Munich</span>
                        </div>
                    </Link>

                    <div className="hidden md:block">
                        <nav className="segmented">
                            {TABS.map((tab) => (
                                <Link key={tab.key} to={tabTarget(tab)} data-active={isActive(tab)} className="segment">
                                    {tab.label}
                                    {showPlanCount(tab) &&
                                        <span className="count-badge inline-block ml-1.5">{plan.length}</span>}
                                </Link>
                            ))}
                        </nav>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                        <div
                            className="hidden lg:inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-blue-50/80 border border-blue-200/60 text-blue-700 text-xs font-medium">
                            <span className="size-2 rounded-full bg-blue-600"/>
                            {CURRENT_SEMESTER.label}
                        </div>
                        <Link
                            to="/profile"
                            className="size-8 sm:size-9 rounded-full bg-slate-900 text-white font-semibold text-xs flex items-center justify-center hover:ring-2 hover:ring-blue-500/30 transition"
                            title={username ? `Your profile (${username})` : 'Your profile'}
                        >
                            {initialsOf(profile, 'ME')}
                        </Link>
                    </div>
                </div>
            </header>

            {}
            <nav
                className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t border-slate-200 grid grid-cols-3 pb-[env(safe-area-inset-bottom)]"
                aria-label="Main"
            >
                {TABS.map((tab) => (
                    <Link
                        key={tab.key}
                        to={tabTarget(tab)}
                        data-active={isActive(tab)}
                        className="relative flex flex-col items-center gap-0.5 py-2 text-2xs font-semibold text-slate-500 data-active:text-blue-700"
                    >
                        <tab.icon className="size-5"/>
                        {tab.label}
                        {showPlanCount(tab) &&
                            <span className="count-badge absolute top-1 left-1/2 ml-2">{plan.length}</span>}
                    </Link>
                ))}
            </nav>
        </>
    );
}
