// hash router: #/courses/IN2361 -> { name: 'course', params: { id: 'IN2361' } }.
import {useEffect, useState} from 'react';

const ROUTES = [
    {name: 'finder', pattern: /^\/?$/},
    {name: 'matches', pattern: /^\/matches\/?$/},
    {name: 'catalog', pattern: /^\/courses\/?$/},
    {name: 'course', pattern: /^\/courses\/(?<id>[^/]+)\/?$/},
    {name: 'plan', pattern: /^\/plan\/?$/},
    {name: 'profile', pattern: /^\/profile\/?$/},
];

function parseHash(hash) {
    const path = hash.replace(/^#/, '').split('?')[0];
    for (const route of ROUTES) {
        const match = path.match(route.pattern);
        if (match) {
            const params = Object.fromEntries(Object.entries(match.groups || {}).map(([k, v]) => [k, decodeURIComponent(v)]));
            return {name: route.name, params};
        }
    }
    return {name: 'notFound', params: {}};
}

export function useRoute() {
    const [route, setRoute] = useState(() => parseHash(window.location.hash));
    useEffect(() => {
        const onHashChange = () => {
            setRoute(parseHash(window.location.hash));
            window.scrollTo(0, 0);
        };
        window.addEventListener('hashchange', onHashChange);
        return () => window.removeEventListener('hashchange', onHashChange);
    }, []);
    return route;
}

export function navigate(path) {
    window.location.hash = path;
}

export function Link({to, ...props}) {
    return <a href={`#${to}`} {...props}/>;
}
