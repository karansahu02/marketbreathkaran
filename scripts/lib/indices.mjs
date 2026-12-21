// Curated broad + sectoral/thematic indices shown on the dashboard.
// Names are matched case-insensitively against NSE's ind_close_all file;
// any name NSE renames or stops publishing is simply omitted (never invented).
export const INDEX_META = {
  'Nifty 50': 'Broad', 'Nifty Next 50': 'Broad', 'Nifty 100': 'Broad', 'Nifty 200': 'Broad',
  'Nifty 500': 'Broad', 'Nifty Total Market': 'Broad', 'Nifty Midcap 50': 'Broad',
  'NIFTY Midcap 100': 'Broad', 'Nifty Midcap 150': 'Broad', 'Nifty Smallcap 50': 'Broad',
  'NIFTY Smallcap 100': 'Broad', 'Nifty Smallcap 250': 'Broad', 'NIFTY LargeMidcap 250': 'Broad',
  'Nifty MidSmallcap 400': 'Broad', 'Nifty Microcap 250': 'Broad', 'Nifty500 Multicap 50:25:25': 'Broad',
  'Nifty Auto': 'Sectoral', 'Nifty Bank': 'Sectoral', 'Nifty Financial Services': 'Sectoral',
  'Nifty FMCG': 'Sectoral', 'Nifty Healthcare': 'Sectoral', 'Nifty IT': 'Sectoral',
  'Nifty Media': 'Sectoral', 'Nifty Metal': 'Sectoral', 'Nifty Pharma': 'Sectoral',
  'Nifty Private Bank': 'Sectoral', 'Nifty PSU Bank': 'Sectoral', 'Nifty Realty': 'Sectoral',
  'Nifty Consumer Durables': 'Sectoral', 'Nifty Oil & Gas': 'Sectoral', 'Nifty MidSmall Healthcare': 'Sectoral',
  'Nifty MidSmall IT & Telecom': 'Sectoral', 'Nifty Financial Services 25/50': 'Sectoral',
  'Nifty Commodities': 'Thematic', 'Nifty Consumption': 'Thematic', 'Nifty CPSE': 'Thematic',
  'Nifty Energy': 'Thematic', 'Nifty Infrastructure': 'Thematic', 'Nifty MNC': 'Thematic',
  'Nifty PSE': 'Thematic', 'Nifty Services Sector': 'Thematic', 'Nifty India Defence': 'Thematic',
  'Nifty India Manufacturing': 'Thematic', 'Nifty India Tourism': 'Thematic', 'Nifty Mobility': 'Thematic',
  'Nifty Housing': 'Thematic', 'Nifty Transportation & Logistics': 'Thematic', 'Nifty EV & New Age Automotive': 'Thematic',
  'Nifty Rural': 'Thematic', 'Nifty100 ESG': 'Thematic', 'Nifty Dividend Opportunities 50': 'Strategy',
  'Nifty Quality 30': 'Strategy', 'Nifty Alpha 50': 'Strategy', 'Nifty Low Volatility 50': 'Strategy',
  'Nifty Midcap Select': 'Broad', 'Nifty MidSmall Financial Services': 'Sectoral',
  'Nifty500 Healthcare': 'Sectoral', 'Nifty Chemicals': 'Sectoral', 'Nifty Cement': 'Sectoral',
};
export const WANTED_INDICES = Object.keys(INDEX_META);
export const canonicalIndexName = name => WANTED_INDICES.find(w => w.toLowerCase() === String(name).trim().toLowerCase()) || null;
