import React, { useState } from 'react';
import { ArrowLeft, FlaskConical, Syringe, Thermometer, Clock, ChevronDown, ChevronUp, BookOpen, FileText, Download, Lock, Eye, EyeOff, KeyRound } from 'lucide-react';
import Header from './Header';
import Footer from './Footer';
import { useCart } from '../hooks/useCart';
import { usePortalProtocols } from '../hooks/usePortalProtocols';
import type { Protocol } from '../hooks/useProtocols';

/** Every photo of an image protocol (max 2), falling back to the legacy single image. */
const protocolImageUrls = (protocol: Protocol): string[] =>
    protocol.image_urls?.length ? protocol.image_urls : protocol.file_url ? [protocol.file_url] : [];

type ProtocolPhotosProps = {
    name: string;
    urls: string[];
};

/** Stacked protocol photos (page 1, page 2) sized for reading on a phone. */
const ProtocolPhotos = ({ name, urls }: ProtocolPhotosProps) => {
    if (!urls.length) return null;
    const isMulti = urls.length > 1;
    return (
        <div className="mt-4 space-y-4">
            {urls.map((url, index) => (
                <figure key={url} className="max-w-2xl mx-auto">
                    <img
                        src={url}
                        alt={isMulti ? `${name} protocol photo ${index + 1} of ${urls.length}` : `${name} protocol`}
                        loading={index === 0 ? 'eager' : 'lazy'}
                        className="w-full rounded-xl shadow-sm"
                    />
                    {isMulti && (
                        <figcaption className="mt-2 text-center text-xs font-medium text-charcoal-500">
                            Photo {index + 1} of {urls.length}
                        </figcaption>
                    )}
                </figure>
            ))}
        </div>
    );
};

interface UnlockCardProps {
    onUnlock: (password: string) => Promise<{ success: boolean; error?: string }>;
    unlocking: boolean;
    error: string | null;
}

const UnlockCard: React.FC<UnlockCardProps> = ({ onUnlock, unlocking, error }) => {
    const [password, setPassword] = useState('');
    const [showPassword, setShowPassword] = useState(false);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!password || unlocking) return;
        const result = await onUnlock(password);
        if (result.success) setPassword('');
    };

    return (
        <div className="bg-white rounded-2xl shadow-soft border border-brand-100 p-6 sm:p-8 max-w-md mx-auto">
            <div className="w-14 h-14 rounded-full bg-brand-50 flex items-center justify-center mx-auto mb-4">
                <Lock className="w-6 h-6 text-rose-500" />
            </div>
            <h2 className="font-heading text-xl font-semibold text-charcoal-900 text-center mb-1">
                Protocols are for customers
            </h2>
            <p className="text-sm text-charcoal-600 text-center mb-6">
                Enter the protocol password to view dosing protocols and downloads.
            </p>

            <form onSubmit={handleSubmit} noValidate>
                <label htmlFor="protocol-password" className="block text-sm font-medium text-charcoal-700 mb-2">
                    Password
                </label>
                <div className="relative">
                    <input
                        id="protocol-password"
                        type={showPassword ? 'text' : 'password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        autoComplete="current-password"
                        autoCapitalize="none"
                        autoCorrect="off"
                        spellCheck={false}
                        aria-invalid={!!error}
                        aria-describedby={error ? 'protocol-password-error' : 'protocol-password-help'}
                        className={`w-full pl-4 pr-12 py-3 text-base rounded-xl bg-white border ${error ? 'border-red-300' : 'border-brand-200'} text-charcoal-800 shadow-soft focus:ring-2 focus:ring-rose-500 focus:border-transparent transition-all`}
                        placeholder="Enter password"
                    />
                    <button
                        type="button"
                        onClick={() => setShowPassword(v => !v)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="absolute inset-y-0 right-0 px-4 flex items-center text-charcoal-400 hover:text-rose-500 transition-colors"
                    >
                        {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                    </button>
                </div>

                {error && (
                    <p id="protocol-password-error" role="alert" className="text-sm text-red-600 mt-2">
                        {error}
                    </p>
                )}

                <button
                    type="submit"
                    disabled={!password || unlocking}
                    className="w-full mt-4 inline-flex items-center justify-center gap-2 px-6 py-3 bg-rose-500 hover:bg-rose-600 text-white font-semibold rounded-2xl shadow-lg transition-all disabled:opacity-60 disabled:cursor-not-allowed"
                >
                    <KeyRound className="w-4 h-4" />
                    {unlocking ? 'Unlocking...' : 'Unlock Protocols'}
                </button>
            </form>

            <p id="protocol-password-help" className="text-xs text-charcoal-500 text-center mt-4">
                The password is included in your order confirmation email. Can't find it? Message the shop and we'll send it to you.
            </p>
        </div>
    );
};

const ProtocolGuide: React.FC = () => {
    const { cartItems } = useCart();
    const { protocols, loading, locked, unlock, lock, unlocking, error } = usePortalProtocols();
    const [expandedProtocol, setExpandedProtocol] = useState<string | null>(null);
    const [selectedCategory, setSelectedCategory] = useState<string>('all');

    const toggleProtocol = (id: string) => {
        setExpandedProtocol(expandedProtocol === id ? null : id);
    };

    const handleBackToHome = () => {
        window.location.href = '/';
    };

    // Filter only active protocols, and hide placeholder rows with no real dosing data
    const activeProtocols = protocols.filter(
        p => p.active && p.dosage !== 'Consult healthcare professional for dosing'
    );

    // Get unique categories
    const categories = ['all', ...Array.from(new Set(activeProtocols.map(p => p.category)))];

    // Filter by selected category
    const filteredProtocols = selectedCategory === 'all'
        ? activeProtocols
        : activeProtocols.filter(p => p.category === selectedCategory);

    return (
        <div className="min-h-screen bg-gradient-to-br from-[#FADADD] via-[#FDF5F7] to-white">
            <Header
                cartItemsCount={cartItems.reduce((sum, item) => sum + item.quantity, 0)}
                onCartClick={() => { }}
                onMenuClick={handleBackToHome}
            />

            <main className="container mx-auto px-4 py-8 max-w-4xl">
                {/* Back Button */}
                <button
                    onClick={handleBackToHome}
                    className="flex items-center gap-2 text-charcoal-600 hover:text-rose-500 transition-colors mb-6 group"
                >
                    <ArrowLeft className="w-4 h-4 group-hover:-translate-x-1 transition-transform" />
                    <span className="text-sm font-medium">Back to Home</span>
                </button>

                {/* Header */}
                <div className="text-center mb-10">
                    <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white/80 backdrop-blur-sm border border-brand-200 shadow-soft mb-4">
                        <BookOpen className="w-4 h-4 text-rose-500" />
                        <span className="text-xs font-medium text-charcoal-700 uppercase tracking-widest">Protocol Guide</span>
                    </div>
                    <h1 className="font-heading text-3xl sm:text-4xl font-bold text-charcoal-900 mb-3">
                        Peptide Protocol Guide
                    </h1>
                    <p className="text-charcoal-600 max-w-2xl mx-auto">
                        General dosage guidelines and protocols for peptides. Always consult with a healthcare professional before use.
                    </p>
                </div>



                {locked ? (
                    <UnlockCard onUnlock={unlock} unlocking={unlocking} error={error} />
                ) : (
                <>
                <div className="flex justify-end -mt-6 mb-4">
                    <button
                        onClick={lock}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/80 border border-brand-200 text-xs font-medium text-charcoal-600 hover:text-rose-500 shadow-soft transition-colors"
                        title="Lock protocols on this device"
                    >
                        <Lock className="w-3.5 h-3.5" />
                        Lock
                    </button>
                </div>

                {/* General Guidelines */}
                <div className="bg-white rounded-2xl shadow-soft border border-brand-100 p-6 mb-8">
                    <h2 className="font-heading text-xl font-semibold text-charcoal-900 mb-4 flex items-center gap-2">
                        <Syringe className="w-5 h-5 text-rose-500" />
                        General Injection Guidelines
                    </h2>
                    <ul className="space-y-3 text-sm text-charcoal-700">
                        <li className="flex items-start gap-2">
                            <span className="w-1.5 h-1.5 rounded-full bg-rose-400 mt-2 flex-shrink-0"></span>
                            <span><strong>Reconstitution:</strong> Use bacteriostatic water. Add slowly along the vial wall, don't shake.</span>
                        </li>
                        <li className="flex items-start gap-2">
                            <span className="w-1.5 h-1.5 rounded-full bg-rose-400 mt-2 flex-shrink-0"></span>
                            <span><strong>Injection sites:</strong> Rotate between abdomen, thigh, and upper arm.</span>
                        </li>
                        <li className="flex items-start gap-2">
                            <span className="w-1.5 h-1.5 rounded-full bg-rose-400 mt-2 flex-shrink-0"></span>
                            <span><strong>Needle size:</strong> 29-31 gauge insulin syringes for subcutaneous injections.</span>
                        </li>
                        <li className="flex items-start gap-2">
                            <span className="w-1.5 h-1.5 rounded-full bg-rose-400 mt-2 flex-shrink-0"></span>
                            <span><strong>Timing:</strong> Most peptides are best taken on an empty stomach or before bed.</span>
                        </li>
                    </ul>
                </div>

                {/* Storage Guidelines */}
                <div className="bg-white rounded-2xl shadow-soft border border-brand-100 p-6 mb-8">
                    <h2 className="font-heading text-xl font-semibold text-charcoal-900 mb-4 flex items-center gap-2">
                        <Thermometer className="w-5 h-5 text-rose-500" />
                        Storage Guidelines
                    </h2>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                        <div className="bg-brand-50 rounded-xl p-4">
                            <p className="font-semibold text-charcoal-800 mb-1">Lyophilized (Powder)</p>
                            <p className="text-charcoal-600">Store at -20°C for long-term. Stable at 2-8°C for weeks.</p>
                        </div>
                        <div className="bg-brand-50 rounded-xl p-4">
                            <p className="font-semibold text-charcoal-800 mb-1">Reconstituted</p>
                            <p className="text-charcoal-600">Refrigerate at 2-8°C. Use within 14-28 days depending on peptide.</p>
                        </div>
                    </div>
                </div>

                {/* Protocol Cards */}
                <h2 className="font-heading text-xl font-semibold text-charcoal-900 mb-4 flex items-center gap-2">
                    <FlaskConical className="w-5 h-5 text-rose-500" />
                    Peptide Protocols
                </h2>

                {/* Category Filter Dropdown */}
                <div className="mb-6">
                    <label className="block text-sm font-medium text-charcoal-600 mb-2">Filter by Category</label>
                    <select
                        value={selectedCategory}
                        onChange={(e) => setSelectedCategory(e.target.value)}
                        className="w-full sm:w-64 px-4 py-3 rounded-xl bg-white border border-brand-200 text-charcoal-800 font-medium shadow-soft focus:ring-2 focus:ring-rose-500 focus:border-transparent transition-all cursor-pointer"
                    >
                        {categories.map((category) => (
                            <option key={category} value={category}>
                                {category === 'all' ? '📋 All Categories' : category}
                            </option>
                        ))}
                    </select>
                    <p className="text-xs text-charcoal-500 mt-1">{filteredProtocols.length} protocol(s) found</p>
                </div>

                {loading ? (
                    <div className="flex items-center justify-center py-12">
                        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-rose-500"></div>
                    </div>
                ) : filteredProtocols.length === 0 ? (
                    <div className="bg-white rounded-2xl shadow-soft border border-brand-100 p-8 text-center">
                        <p className="text-charcoal-500">No protocols found in this category.</p>
                    </div>
                ) : (
                    <div className="space-y-4">
                        {filteredProtocols.map((protocol) => (
                            <div
                                key={protocol.id}
                                className="bg-white rounded-2xl shadow-soft border border-brand-100 overflow-hidden"
                            >
                                <button
                                    onClick={() => toggleProtocol(protocol.id)}
                                    className="w-full p-5 flex items-center justify-between text-left hover:bg-brand-50/50 transition-colors"
                                >
                                    <div>
                                        <span className="text-xs font-medium text-rose-500 uppercase tracking-wider">{protocol.category}</span>
                                        <h3 className="font-heading text-lg font-semibold text-charcoal-900 mt-1">{protocol.name}</h3>
                                    </div>
                                    {expandedProtocol === protocol.id ? (
                                        <ChevronUp className="w-5 h-5 text-charcoal-400" />
                                    ) : (
                                        <ChevronDown className="w-5 h-5 text-charcoal-400" />
                                    )}
                                </button>

                                {expandedProtocol === protocol.id && (
                                    <div className="px-5 pb-5 border-t border-brand-100">
                                        {/* Image content */}
                                        {protocol.content_type === 'image' && (
                                            <ProtocolPhotos name={protocol.name} urls={protocolImageUrls(protocol)} />
                                        )}

                                        {/* File content */}
                                        {protocol.content_type === 'file' && protocol.file_url && (
                                            <div className="mt-4">
                                                <a
                                                    href={protocol.file_url}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    className="flex items-center gap-3 p-4 bg-brand-50 rounded-xl hover:bg-brand-100 transition-colors group"
                                                >
                                                    <div className="w-12 h-12 bg-white rounded-lg flex items-center justify-center shadow-sm">
                                                        <FileText className="w-6 h-6 text-rose-500" />
                                                    </div>
                                                    <div className="flex-1">
                                                        <p className="text-sm font-semibold text-charcoal-800">{protocol.name} Protocol</p>
                                                        <p className="text-xs text-charcoal-500">Click to view or download</p>
                                                    </div>
                                                    <Download className="w-5 h-5 text-charcoal-400 group-hover:text-rose-500 transition-colors" />
                                                </a>
                                            </div>
                                        )}

                                        {/* Text content: text protocols, and image protocols that also have text */}
                                        {(!protocol.content_type || protocol.content_type === 'text' || !!protocol.dosage?.trim()) && (
                                            <>
                                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mt-4 mb-4">
                                                    <div className="bg-brand-50 rounded-xl p-3">
                                                        <p className="text-xs text-charcoal-500 uppercase tracking-wider">Dosage</p>
                                                        <p className="text-sm font-semibold text-charcoal-800 mt-1">{protocol.dosage}</p>
                                                    </div>
                                                    <div className="bg-brand-50 rounded-xl p-3">
                                                        <p className="text-xs text-charcoal-500 uppercase tracking-wider flex items-center gap-1">
                                                            <Clock className="w-3 h-3" /> Frequency
                                                        </p>
                                                        <p className="text-sm font-semibold text-charcoal-800 mt-1">{protocol.frequency}</p>
                                                    </div>
                                                    <div className="bg-brand-50 rounded-xl p-3">
                                                        <p className="text-xs text-charcoal-500 uppercase tracking-wider">Duration</p>
                                                        <p className="text-sm font-semibold text-charcoal-800 mt-1">{protocol.duration}</p>
                                                    </div>
                                                </div>

                                                {protocol.notes && protocol.notes.length > 0 && (
                                                    <div className="mb-4">
                                                        <p className="text-xs text-charcoal-500 uppercase tracking-wider mb-2">Protocol Notes</p>
                                                        <ul className="space-y-2">
                                                            {protocol.notes.map((note, idx) => (
                                                                <li key={idx} className="flex items-start gap-2 text-sm text-charcoal-700">
                                                                    <span className="w-1.5 h-1.5 rounded-full bg-rose-400 mt-2 flex-shrink-0"></span>
                                                                    {note}
                                                                </li>
                                                            ))}
                                                        </ul>
                                                    </div>
                                                )}

                                                {protocol.storage && (
                                                    <div className="bg-amber-50 rounded-xl p-3">
                                                        <p className="text-xs text-amber-700 flex items-center gap-1">
                                                            <Thermometer className="w-3 h-3" />
                                                            <strong>Storage:</strong> {protocol.storage}
                                                        </p>
                                                    </div>
                                                )}
                                            </>
                                        )}
                                    </div>
                                )}
                            </div>
                        ))}
                    </div>
                )}

                {error && !loading && (
                    <p role="alert" className="text-sm text-red-600 text-center mt-4">{error}</p>
                )}
                </>
                )}

                {/* CTA */}
                <div className="text-center mt-10">
                    <a
                        href="/calculator"
                        className="inline-flex items-center gap-2 px-6 py-3 bg-rose-500 hover:bg-rose-600 text-white font-semibold rounded-2xl shadow-lg transition-all"
                    >
                        <FlaskConical className="w-4 h-4" />
                        Use Peptide Calculator
                    </a>
                </div>
            </main>

            <Footer />
        </div>
    );
};

export default ProtocolGuide;
