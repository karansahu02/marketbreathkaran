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

// Official NSE constituent CSVs: ind_<slug>list.csv on nsearchives.nseindia.com.
// Only slugs verified (2026-12-21) to return a CSV with a Symbol column are
// listed. Indices not listed here simply have no clickable constituent list
// on the site; the updater skips them instead of guessing a URL.
export const INDEX_CONSTITUENT_SLUGS = {
  'Nifty 50': 'nifty50',
  'Nifty Next 50': 'niftynext50',
  'Nifty 100': 'nifty100',
  'Nifty 200': 'nifty200',
  'Nifty 500': 'nifty500',
  'Nifty Midcap 50': 'niftymidcap50',
  'NIFTY Midcap 100': 'niftymidcap100',
  'Nifty Midcap 150': 'niftymidcap150',
  'Nifty Smallcap 50': 'niftysmallcap50',
  'NIFTY Smallcap 100': 'niftysmallcap100',
  'Nifty Smallcap 250': 'niftysmallcap250',
  'NIFTY LargeMidcap 250': 'niftylargemidcap250',
  'Nifty MidSmallcap 400': 'niftymidsmallcap400',
  'Nifty Auto': 'niftyauto',
  'Nifty Bank': 'niftybank',
  'Nifty Financial Services': 'niftyfinance',
  'Nifty FMCG': 'niftyfmcg',
  'Nifty Healthcare': 'niftyhealthcare',
  'Nifty IT': 'niftyit',
  'Nifty Media': 'niftymedia',
  'Nifty Metal': 'niftymetal',
  'Nifty Pharma': 'niftypharma',
  'Nifty Private Bank': 'nifty_privatebank',
  'Nifty PSU Bank': 'niftypsubank',
  'Nifty Realty': 'niftyrealty',
  'Nifty Consumer Durables': 'niftyconsumerdurables',
  'Nifty Oil & Gas': 'niftyoilgas',
  'Nifty Financial Services 25/50': 'niftyfinancialservices25_50',
  'Nifty Commodities': 'niftycommodities',
  'Nifty Consumption': 'niftyconsumption',
  'Nifty CPSE': 'niftycpse',
  'Nifty Energy': 'niftyenergy',
  'Nifty Infrastructure': 'niftyinfra',
  'Nifty MNC': 'niftymnc',
  'Nifty PSE': 'niftypse',
  'Nifty Dividend Opportunities 50': 'niftydivopp50',
};
