import React, { useState, FormEvent } from "react";
import {
  Lock,
  Mail,
  Eye,
  EyeOff,
  AlertCircle,
  LogIn,
  TrendingUp,
  Settings,
  CheckCircle2,
  FlaskConical,
  Database,
  CloudOff,
  Server,
} from "lucide-react";
import { signInWithPassword, AuthSession } from "../services/authService";
import { getLoginScreenBranding } from "../services/tenantService";
import {
  getDbConnectionOverride,
  isContingencyOfflineMode,
} from "../services/dbConfigService";
import { ContingencyDbModal } from "./ContingencyDbModal";

export function LoginScreen({
  onLoginSuccess,
  onEnterSandbox,
}: {
  onLoginSuccess: (session: AuthSession) => void;
  onEnterSandbox?: () => void;
}) {
  const brand = getLoginScreenBranding();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [bgLoaded, setBgLoaded] = useState(true);
  const [contingencyOpen, setContingencyOpen] = useState(false);

  const dbOverride = getDbConnectionOverride();
  const isOfflineContingency = isContingencyOfflineMode();
  const looksLikeQuotaOrOutage = /cota|egress|suspens|exced|indispon|conex|servidor|timeout|falha/i.test(errorMsg);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setErrorMsg("");
    setSubmitting(true);
    try {
      const session = await signInWithPassword(email, password);
      onLoginSuccess(session);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Não foi possível entrar.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="relative h-screen w-screen overflow-y-auto overflow-x-hidden flex flex-col items-center justify-center px-4 py-8 select-none font-['Plus_Jakarta_Sans',-apple-system,BlinkMacSystemFont,'Segoe_UI',sans-serif] bg-[radial-gradient(circle_at_82%_48%,#0746b8_0%,#032774_42%,#00164d_100%)]">
      {/* Foto industrial à esquerda com fusão suave para o azul marinho */}
      {bgLoaded && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-y-0 left-0 w-full md:w-[44%] lg:w-[34%] overflow-hidden opacity-35 md:opacity-100"
        >
          <img
            src="/assets/forpack-extrusion-bg.jpg"
            alt={`Linha de extrusão e bobinamento de filme plástico ${brand.nomeFantasia}`}
            referrerPolicy="no-referrer"
            onError={() => setBgLoaded(false)}
            className="h-full w-full object-cover object-left"
          />
          <div className="absolute inset-0 bg-[linear-gradient(90deg,rgba(0,20,72,0.18)_0%,rgba(0,22,77,0.45)_55%,#001852_100%)]" />
          <div className="absolute inset-0 bg-[linear-gradient(180deg,rgba(0,18,64,0.45)_0%,rgba(0,18,64,0)_25%,rgba(0,18,64,0)_75%,rgba(0,18,64,0.55)_100%)]" />
        </div>
      )}

      {/* Ondas geométricas azuis sutis à direita */}
      <svg
        aria-hidden="true"
        viewBox="0 0 1440 900"
        preserveAspectRatio="none"
        className="pointer-events-none fixed inset-0 h-full w-full opacity-55"
      >
        <defs>
          <linearGradient id="forpackWave1" x1="0%" y1="100%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#05389e" stopOpacity="0.1" />
            <stop offset="100%" stopColor="#0f5fff" stopOpacity="0.48" />
          </linearGradient>
          <linearGradient id="forpackWave2" x1="20%" y1="100%" x2="100%" y2="10%">
            <stop offset="0%" stopColor="#02246b" stopOpacity="0.1" />
            <stop offset="100%" stopColor="#1b74ff" stopOpacity="0.34" />
          </linearGradient>
        </defs>
        <path
          d="M 880 900 C 960 540, 1140 240, 1440 70 L 1440 900 Z"
          fill="url(#forpackWave1)"
        />
        <path
          d="M 1030 900 C 1100 620, 1240 360, 1440 240 L 1440 900 Z"
          fill="url(#forpackWave2)"
        />
      </svg>

      {/* Conteúdo central */}
      <div className="relative z-10 w-full max-w-[660px] flex flex-col items-center">
        {/* Identidade White-Label */}
        <header className="flex items-center justify-center gap-4 sm:gap-5 mb-6 sm:mb-7">
          {brand.logoDataUrl ? (
            <div className="w-14 h-14 sm:w-[66px] sm:h-[66px] rounded-2xl flex items-center justify-center bg-white/10 border border-white/20 p-2 shrink-0 overflow-hidden">
              <img src={brand.logoDataUrl} alt={brand.nomeFantasia} className="w-full h-full object-contain" />
            </div>
          ) : (
            <div
              className="w-14 h-14 sm:w-[66px] sm:h-[66px] rounded-2xl flex items-center justify-center text-white font-extrabold text-2xl sm:text-[28px] tracking-tight shadow-[0_12px_30px_rgba(0,95,255,0.45)] shrink-0"
              style={{
                background: `linear-gradient(145deg, ${brand.corPrimaria || "#1685ff"} 0%, #0047e0 100%)`,
              }}
            >
              {brand.sigla || "FP"}
            </div>
          )}
          <span aria-hidden="true" className="w-[1.5px] h-11 sm:h-13 bg-white/75 rounded-full" />
          <div className="text-left">
            <strong className="block text-[26px] sm:text-[34px] font-extrabold text-white tracking-[0.02em] leading-none">
              {brand.nomeFantasia}
            </strong>
            <small className="block text-[11px] sm:text-[13px] font-bold tracking-[0.26em] text-[#4ea3ff] mt-1.5">
              {brand.subtitulo}
            </small>
          </div>
        </header>

        {/* Card principal de login */}
        <section className="w-full bg-white rounded-[22px] shadow-[0_26px_65px_rgba(0,10,45,0.55)] overflow-hidden">
          {/* Filete azul superior do card */}
          <div className="h-[4px] w-full bg-[linear-gradient(90deg,#1b7cff_0%,#0454f2_50%,#1b7cff_100%)]" />

          <div className="px-6 sm:px-11 pt-7 sm:pt-8 pb-6 sm:pb-7">
            {/* Cabeçalho do card */}
            <div className="text-center mb-6">
              <div className="inline-flex items-center justify-center gap-3">
                <span
                  aria-hidden="true"
                  className="inline-flex items-center justify-center w-9 h-10 shrink-0"
                >
                  <svg viewBox="0 0 36 40" className="w-9 h-10 drop-shadow-xs">
                    <defs>
                      <linearGradient id="shieldBlueGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                        <stop offset="0%" stopColor="#1b84ff" />
                        <stop offset="100%" stopColor="#0044dc" />
                      </linearGradient>
                    </defs>
                    <path
                      d="M18 1.5L32.5 7.2V18.6C32.5 28.2 26.2 35.6 18 38.5C9.8 35.6 3.5 28.2 3.5 18.6V7.2L18 1.5Z"
                      fill="url(#shieldBlueGrad)"
                    />
                    <rect x="12.5" y="17.2" width="11" height="8.5" rx="2" fill="#ffffff" />
                    <path
                      d="M14.5 17.2V14.4C14.5 12.5 16.05 11 18 11C19.95 11 21.5 12.5 21.5 14.4V17.2"
                      fill="none"
                      stroke="#ffffff"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                    />
                    <circle cx="18" cy="21.4" r="1.15" fill="#004be0" />
                  </svg>
                </span>
                <h1 className="text-[21px] sm:text-[26px] font-extrabold text-[#0b1f44] tracking-tight leading-tight">
                  Entrar no painel de produção
                </h1>
              </div>
              <p className="text-[13px] sm:text-[14.5px] text-slate-600 mt-1.5">
                Use o e-mail e a senha cadastrados para sua equipe ou terminal.
              </p>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              {(dbOverride || isOfflineContingency) && (
                <div
                  className={`flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border text-xs font-semibold ${
                    isOfflineContingency
                      ? "bg-amber-50 border-amber-200 text-amber-900"
                      : "bg-emerald-50 border-emerald-200 text-emerald-900"
                  }`}
                >
                  <span className="inline-flex items-center gap-1.5">
                    {isOfflineContingency ? <CloudOff size={14} /> : <Server size={14} />}
                    <span>
                      {isOfflineContingency
                        ? "Modo Contingência Local ativo neste terminal"
                        : `Banco Contingencial: ${dbOverride?.label || dbOverride?.url}`}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setContingencyOpen(true)}
                    className="underline font-bold cursor-pointer hover:opacity-80"
                  >
                    Configurar
                  </button>
                </div>
              )}

              {errorMsg && (
                <div
                  role="alert"
                  className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs sm:text-sm font-semibold space-y-2.5"
                >
                  <div className="flex items-start gap-2.5">
                    <AlertCircle size={17} className="shrink-0 mt-0.5" />
                    <span>{errorMsg}</span>
                  </div>
                  {looksLikeQuotaOrOutage && (
                    <button
                      type="button"
                      onClick={() => setContingencyOpen(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold cursor-pointer transition"
                    >
                      <Database size={13} />
                      <span>Abrir Contingência / Trocar Banco Agora</span>
                    </button>
                  )}
                </div>
              )}

              {/* Campo E-mail */}
              <div className="space-y-1.5">
                <label
                  htmlFor="login-email"
                  className="inline-flex items-center gap-2 text-xs font-extrabold text-[#0d2854] uppercase tracking-wider"
                >
                  <Mail size={14} className="text-[#0c4da8] shrink-0" />
                  <span>E-MAIL</span>
                </label>
                <input
                  id="login-email"
                  type="email"
                  autoComplete="email"
                  autoFocus
                  required
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (errorMsg) setErrorMsg("");
                  }}
                  placeholder="seu-email@empresa.com.br"
                  disabled={submitting}
                  className="w-full h-12 px-4 bg-white border border-slate-300 rounded-[11px] text-[15px] text-slate-900 placeholder:text-slate-400 outline-none focus:border-[#0a58f5] focus:ring-4 focus:ring-blue-100 transition"
                />
              </div>

              {/* Campo Senha */}
              <div className="space-y-1.5">
                <label
                  htmlFor="login-password"
                  className="inline-flex items-center gap-2 text-xs font-extrabold text-[#0d2854] uppercase tracking-wider"
                >
                  <Lock size={14} className="text-[#0c4da8] shrink-0" />
                  <span>SENHA</span>
                </label>
                <div className="relative">
                  <input
                    id="login-password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      if (errorMsg) setErrorMsg("");
                    }}
                    placeholder="Digite sua senha"
                    disabled={submitting}
                    className="w-full h-12 pl-4 pr-12 bg-white border border-slate-300 rounded-[11px] text-[15px] text-slate-900 placeholder:text-slate-400 outline-none focus:border-[#0a58f5] focus:ring-4 focus:ring-blue-100 transition"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    tabIndex={-1}
                    aria-label={showPassword ? "Ocultar senha" : "Mostrar senha"}
                    title={showPassword ? "Ocultar senha" : "Mostrar senha"}
                    className="absolute right-2 top-1/2 -translate-y-1/2 min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg text-slate-400 hover:text-[#0a58f5] transition cursor-pointer"
                  >
                    {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
              </div>

              {/* Botão Entrar */}
              <button
                type="submit"
                disabled={submitting}
                className="w-full h-[52px] mt-3 rounded-[11px] text-white font-bold text-[15.5px] shadow-[0_10px_24px_rgba(4,84,242,0.34)] bg-[linear-gradient(90deg,#005eff_0%,#0045e6_100%)] hover:brightness-105 active:scale-[0.995] disabled:opacity-65 disabled:cursor-not-allowed flex items-center justify-center gap-2.5 transition cursor-pointer whitespace-nowrap"
              >
                <LogIn size={18} />
                <span>{submitting ? "Verificando acesso..." : "Entrar no Sistema"}</span>
              </button>
            </form>

            {/* Rodapé interno do card com separador e acesso Sandbox */}
            <div className="mt-6 space-y-3">
              {onEnterSandbox && (
                <button
                  type="button"
                  onClick={onEnterSandbox}
                  className="w-full py-2.5 px-4 rounded-[11px] border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 font-bold text-xs flex items-center justify-center gap-2 transition cursor-pointer"
                >
                  <FlaskConical size={15} className="text-blue-600" />
                  <span>Entrar no Ambiente Demo (Sandbox Comercial)</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setContingencyOpen(true)}
                className="w-full py-2.5 px-4 rounded-[11px] border border-amber-200 bg-amber-50/80 hover:bg-amber-100/80 text-amber-950 font-bold text-xs flex items-center justify-center gap-2 transition cursor-pointer"
              >
                <Database size={15} className="text-amber-700 shrink-0" />
                <span>Cota atingida ou falha no servidor? Contingência &amp; Backup</span>
              </button>
              <div className="relative flex items-center justify-center">
                <div className="w-full border-t border-slate-200" />
                <span className="bg-white px-2.5 text-[#0f459e] relative">
                  <Lock size={14} />
                </span>
              </div>
              <p className="text-center text-xs text-slate-600">
                Sessão mantida automaticamente no terminal até clicar em Sair.
              </p>
            </div>
          </div>
        </section>

        {/* Faixa inferior de pilares FORPACK */}
        <footer className="mt-6 sm:mt-7 flex flex-wrap items-center justify-center gap-x-5 gap-y-3 sm:gap-x-7 text-white/95">
          <div className="flex items-center gap-2.5">
            <TrendingUp size={20} strokeWidth={1.8} className="text-white shrink-0" />
            <span className="text-[12.5px] sm:text-[13px] font-medium leading-tight">
              Mais<br className="hidden sm:inline" /> Produtividade
            </span>
          </div>

          <span aria-hidden="true" className="hidden sm:block w-px h-7 bg-white/25" />

          <div className="flex items-center gap-2.5">
            <Settings size={20} strokeWidth={1.8} className="text-white shrink-0" />
            <span className="text-[12.5px] sm:text-[13px] font-medium leading-tight">
              Controle<br className="hidden sm:inline" /> Total
            </span>
          </div>

          <span aria-hidden="true" className="hidden sm:block w-px h-7 bg-white/25" />

          <div className="flex items-center gap-2.5">
            <CheckCircle2 size={20} strokeWidth={1.8} className="text-white shrink-0" />
            <span className="text-[12.5px] sm:text-[13px] font-medium leading-tight">
              Gestão Eficiente
            </span>
          </div>
        </footer>
      </div>

      <ContingencyDbModal
        isOpen={contingencyOpen}
        onClose={() => setContingencyOpen(false)}
        onContingencyEnter={onLoginSuccess}
        onConnectionChanged={() => setErrorMsg("")}
        currentUserEmail={email}
      />
    </main>
  );
}
