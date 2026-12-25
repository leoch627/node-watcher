// Data and actions every page needs, loaded once by the shell in main.jsx.
//   nodes, summary, subscriptions, imports, system, monitoring, notifications, probes
//   activeProbe, chooseProbe(id)   the testing place whose results are shown
//   selected, setSelected          ids of the nodes ticked on the 节点 page
//   reload()                       fetch everything again
//   notify(text, isError)          short message in the corner
//   go(page, section)              open a page, e.g. go('settings', 'places')
import { createContext, useContext } from 'react';

export const AppContext = createContext(null);
export const useApp = () => useContext(AppContext);
