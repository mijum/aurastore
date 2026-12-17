import React, { useState, useRef, useEffect } from 'react';
import { Link, NavLink, useNavigate, useLocation } from 'react-router-dom';
import { ShoppingBag, Heart, User as UserIcon, Search, Menu, X, Package, LogOut } from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { formatBDT } from '../../utils/formatters';

/** Centre links, in the order the sections appear down the homepage. Hash links jump to those sections. */
const NAV_LINKS: { label: string; to: string; hash?: string }[] = [
  { label: 'Home', to: '/' },
  { label: 'Runway', to: '/#runway', hash: '#runway' },
  { label: 'Hand Rail', to: '/#apparel', hash: '#apparel' },
  { label: 'Aura Orbit', to: '/#orbit', hash: '#orbit' },
  { label: 'Products', to: '/shop' },
];

export const AuraMark: React.FC<{ className?: string }> = ({ className = '' }) => (
  <span className={`inline-flex items-baseline font-display font-extrabold tracking-tight text-neutral-950 [font-stretch:85%] ${className}`}>
    AURA
    <span className="ml-1 h-1.5 w-1.5 rounded-full bg-neutral-950" aria-hidden="true" />
  </span>
);

export const Navbar: React.FC = () => {
  const {
    cartCount,
    wishlist,
    currentUser,
    logout,
    isMobileNavOpen,
    setIsMobileNavOpen,
    setIsCartDrawerOpen,
    products,
    setSearchQuery,
  } = useStore();

  const navigate = useNavigate();
  const location = useLocation();

  const [searchOpen, setSearchOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [userDropdownOpen, setUserDropdownOpen] = useState(false);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchContainerRef = useRef<HTMLDivElement>(null);
  const userMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setUserDropdownOpen(false);
    setSearchOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (userMenuRef.current && !userMenuRef.current.contains(event.target as Node)) setUserDropdownOpen(false);
      if (searchContainerRef.current && !searchContainerRef.current.contains(event.target as Node)) setSearchOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const searchResults = React.useMemo(() => {
    if (!searchTerm.trim()) return [];
    const query = searchTerm.toLowerCase().trim();
    return products
      .filter(
        (p) =>
          p.name.toLowerCase().includes(query) ||
          p.category.toLowerCase().includes(query) ||
          p.tags.some((t) => t.toLowerCase().includes(query)),
      )
      .slice(0, 5);
  }, [searchTerm, products]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (searchTerm.trim()) {
      setSearchQuery(searchTerm.trim());
      navigate(`/shop?search=${encodeURIComponent(searchTerm.trim())}`);
      setSearchOpen(false);
      setSearchTerm('');
    }
  };

  const isActive = (link: (typeof NAV_LINKS)[number]) =>
    link.hash
      ? location.pathname === '/' && location.hash === link.hash
      : link.to === '/'
        ? location.pathname === '/' && !location.hash
        : location.pathname.startsWith(link.to);

  const iconBtn = 'relative grid h-10 w-10 place-items-center rounded-full text-neutral-900 transition-colors hover:bg-neutral-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900/30';

  return (
    <header className="sticky top-0 z-40 border-b border-neutral-100 bg-white/90 backdrop-blur-md">
      <div className="mx-auto max-w-[1400px] px-4 sm:px-10">
        <div className="grid h-[72px] grid-cols-[1fr_auto_1fr] items-center gap-4">
          {/* Left: menu (mobile) + wordmark */}
          <div className="flex items-center gap-2">
            <button
              onClick={() => setIsMobileNavOpen(!isMobileNavOpen)}
              className={`${iconBtn} lg:hidden`}
              aria-label="Toggle navigation menu"
            >
              {isMobileNavOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
            <Link to="/" className="focus:outline-none" aria-label="Aura Store home">
              <AuraMark className="text-[28px] leading-none" />
            </Link>
          </div>

          {/* Centre: nav */}
          <nav className="hidden items-center gap-8 text-[15px] font-medium text-neutral-900 lg:flex" aria-label="Main">
            {NAV_LINKS.map((link) => (
              <NavLink
                key={link.label}
                to={link.to}
                className={`relative py-2 transition-colors hover:text-neutral-500 after:absolute after:inset-x-0 after:bottom-0 after:h-[1.5px] after:origin-left after:bg-neutral-900 after:transition-transform ${
                  isActive(link) ? 'after:scale-x-100' : 'after:scale-x-0'
                }`}
              >
                {link.label}
              </NavLink>
            ))}
          </nav>

          {/* Right: search pill, account, wishlist, bag */}
          <div className="flex items-center justify-end gap-1 sm:gap-2">
            <div className="relative" ref={searchContainerRef}>
              <form onSubmit={handleSearchSubmit} className="relative hidden md:block" role="search">
                <Search className="pointer-events-none absolute left-4 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-neutral-900" />
                <input
                  ref={searchInputRef}
                  type="search"
                  placeholder="Search"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  onFocus={() => setSearchOpen(true)}
                  aria-label="Search products"
                  className="h-11 w-40 rounded-full bg-neutral-100 pl-11 pr-4 text-[15px] text-neutral-900 placeholder-neutral-500 outline-none transition-all hover:bg-neutral-200/70 focus:w-64 focus:bg-neutral-100 focus:ring-2 focus:ring-neutral-900/10 lg:w-44"
                />
              </form>

              <button
                onClick={() => {
                  setSearchOpen(!searchOpen);
                  window.setTimeout(() => document.getElementById('mobile-search')?.focus(), 0);
                }}
                className={`${iconBtn} md:hidden`}
                aria-label="Search"
              >
                <Search className="h-5 w-5" />
              </button>

              {searchOpen && (
                <div className="absolute right-0 top-full z-50 mt-3 w-[min(92vw,380px)] animate-slide-up rounded-2xl border border-neutral-100 bg-white p-3 shadow-[0_24px_60px_-20px_rgba(0,0,0,0.25)]">
                  <form onSubmit={handleSearchSubmit} className="mb-2 md:hidden">
                    <input
                      id="mobile-search"
                      type="search"
                      placeholder="Search products"
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      className="h-11 w-full rounded-full bg-neutral-100 px-4 text-sm outline-none"
                    />
                  </form>
                  {searchTerm.trim() ? (
                    searchResults.length > 0 ? (
                      <div className="space-y-1">
                        {searchResults.map((product) => (
                          <Link
                            key={product.id}
                            to={`/product/${product.slug}`}
                            onClick={() => {
                              setSearchOpen(false);
                              setSearchTerm('');
                            }}
                            className="flex items-center gap-3 rounded-xl p-2 transition-colors hover:bg-neutral-50"
                          >
                            <img src={product.images[0]} alt="" className="h-12 w-12 rounded-lg bg-neutral-100 object-cover" />
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-sm font-medium text-neutral-900">{product.name}</p>
                              <p className="text-xs text-neutral-500">
                                {product.category} · <span className="text-neutral-900">{formatBDT(product.discountPrice ?? product.price)}</span>
                              </p>
                            </div>
                          </Link>
                        ))}
                        <button
                          type="button"
                          onClick={handleSearchSubmit}
                          className="mt-1 w-full rounded-xl py-2 text-center text-xs font-medium text-neutral-900 underline-offset-4 hover:underline"
                        >
                          View all results for “{searchTerm}”
                        </button>
                      </div>
                    ) : (
                      <p className="p-4 text-center text-sm text-neutral-500">Nothing matches “{searchTerm}”.</p>
                    )
                  ) : (
                    <p className="px-2 py-3 text-xs text-neutral-500">Try “hoodie”, “sneakers” or “watch”.</p>
                  )}
                </div>
              )}
            </div>

            <div className="relative" ref={userMenuRef}>
              {currentUser ? (
                <button
                  onClick={() => setUserDropdownOpen(!userDropdownOpen)}
                  className={iconBtn}
                  aria-expanded={userDropdownOpen}
                  aria-haspopup="true"
                  aria-label="Account menu"
                >
                  <img
                    src={currentUser.avatar || `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(currentUser.name)}`}
                    alt=""
                    className="h-6 w-6 rounded-full bg-neutral-200 object-cover"
                  />
                </button>
              ) : (
                <Link to="/login" className={iconBtn} aria-label="Sign in">
                  <UserIcon className="h-5 w-5 stroke-[1.7]" />
                </Link>
              )}

              {userDropdownOpen && currentUser && (
                <div className="absolute right-0 top-full z-50 mt-3 w-56 animate-slide-up rounded-2xl border border-neutral-100 bg-white p-2 shadow-[0_24px_60px_-20px_rgba(0,0,0,0.25)]">
                  <div className="mb-1 border-b border-neutral-100 px-3 py-2">
                    <p className="truncate text-sm font-semibold text-neutral-900">{currentUser.name}</p>
                    <p className="truncate text-xs text-neutral-500">{currentUser.email}</p>
                  </div>
                  {[
                    { to: '/account', icon: UserIcon, label: 'Account' },
                    { to: '/account?tab=orders', icon: Package, label: 'Orders' },
                    { to: '/wishlist', icon: Heart, label: 'Wishlist' },
                  ].map(({ to, icon: Icon, label }) => (
                    <Link
                      key={to}
                      to={to}
                      onClick={() => setUserDropdownOpen(false)}
                      className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm text-neutral-700 transition-colors hover:bg-neutral-50 hover:text-neutral-950"
                    >
                      <Icon className="h-4 w-4" />
                      {label}
                    </Link>
                  ))}
                  <button
                    onClick={() => {
                      logout();
                      setUserDropdownOpen(false);
                    }}
                    className="mt-1 flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-sm text-red-600 transition-colors hover:bg-red-50"
                  >
                    <LogOut className="h-4 w-4" />
                    Sign out
                  </button>
                </div>
              )}
            </div>

            <Link to="/wishlist" className={`${iconBtn} hidden sm:grid`} aria-label={`Wishlist, ${wishlist.length} items`}>
              <Heart className="h-5 w-5 stroke-[1.7]" />
              {wishlist.length > 0 && (
                <span className="absolute right-1 top-1 grid h-4 min-w-4 place-items-center rounded-full bg-neutral-950 px-1 text-[9px] font-bold text-white">
                  {wishlist.length}
                </span>
              )}
            </Link>

            <button
              data-cart-animation-target
              onClick={() => setIsCartDrawerOpen(true)}
              className={iconBtn}
              aria-label={`Shopping bag, ${cartCount} items`}
            >
              <ShoppingBag className="h-5 w-5 stroke-[1.7]" />
              {cartCount > 0 && (
                <span
                  data-cart-badge
                  className="cart-badge-enter absolute right-1 top-1 grid h-4 min-w-4 place-items-center rounded-full bg-neutral-950 px-1 text-[9px] font-bold text-white"
                >
                  {cartCount}
                </span>
              )}
            </button>
          </div>
        </div>
      </div>
    </header>
  );
};
