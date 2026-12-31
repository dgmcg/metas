import { HashRouter, Navigate, Route, Routes } from "react-router-dom";
import type { ReactNode } from "react";
import { configurado } from "./lib/supabase";
import { ProvedorSessao, useSessao } from "./lib/sessao";
import { pode, type Area, type Nivel } from "./lib/areas";
import Layout from "./components/Layout";
import Login from "./pages/Login";
import TrocarSenha from "./pages/TrocarSenha";
import Inicio from "./pages/Inicio";
import Usuarios from "./pages/Usuarios";
import Cadastros from "./pages/Cadastros";
import Calendario from "./pages/Calendario";
import Auditoria from "./pages/Auditoria";
import Catalogo from "./pages/Catalogo";
import Indicador from "./pages/Indicador";
import Anexos from "./pages/Anexos";
import Acervo from "./pages/Acervo";
import Contrato from "./pages/Contrato";
import Instrumento from "./pages/Instrumento";
import Fiscalizacao from "./pages/Fiscalizacao";
import Trimestre from "./pages/Trimestre";
import ImportarParecer from "./pages/ImportarParecer";
import Monitoramento from "./pages/Monitoramento";
import MonitoramentoUnidade from "./pages/MonitoramentoUnidade";
import Descontos from "./pages/Descontos";
import Desconto from "./pages/Desconto";
import Repasses from "./pages/Repasses";
import ImportarHistorico from "./pages/ImportarHistorico";
import { Aviso, Carregando } from "./components/ui";

function Protegida({ children, area, nivel }: { children: ReactNode; area?: Area; nivel?: Nivel }) {
  const { carregando, sessao, perfil } = useSessao();
  if (carregando) return <Carregando />;
  if (!sessao) return <Navigate to="/entrar" replace />;
  if (!perfil) return <Carregando texto="Carregando seu perfil…" />;
  if (perfil.deve_trocar_senha) return <Navigate to="/trocar-senha" replace />;
  if (area && !pode(perfil.acessos, area, nivel)) {
    return (
      <Layout>
        <Aviso tipo="erro" titulo="Sem acesso a esta área">
          Seu perfil não inclui esta área. Se precisar dela, peça ao administrador.
        </Aviso>
      </Layout>
    );
  }
  return <Layout>{children}</Layout>;
}

function Rotas() {
  return (
    <Routes>
      <Route path="/entrar" element={<Login />} />
      <Route path="/trocar-senha" element={<TrocarSenha />} />
      <Route path="/" element={<Protegida><Inicio /></Protegida>} />
      <Route path="/cadastros" element={<Protegida><Cadastros /></Protegida>} />
      <Route path="/calendario" element={<Protegida><Calendario /></Protegida>} />
      <Route path="/modelagem" element={<Protegida><Catalogo /></Protegida>} />
      <Route path="/modelagem/anexos" element={<Protegida><Anexos /></Protegida>} />
      <Route path="/modelagem/:id" element={<Protegida><Indicador /></Protegida>} />
      <Route path="/acervo" element={<Protegida><Acervo /></Protegida>} />
      <Route path="/acervo/instrumento/:id" element={<Protegida><Instrumento /></Protegida>} />
      <Route path="/acervo/:id" element={<Protegida><Contrato /></Protegida>} />
      <Route path="/fiscalizacao" element={<Protegida area="fiscalizacao"><Fiscalizacao /></Protegida>} />
      <Route path="/fiscalizacao/importar" element={<Protegida area="fiscalizacao" nivel="edicao"><ImportarParecer /></Protegida>} />
      <Route path="/fiscalizacao/:id" element={<Protegida area="fiscalizacao"><Trimestre /></Protegida>} />
      <Route path="/monitoramento" element={<Protegida area="monitoramento"><Monitoramento /></Protegida>} />
      <Route path="/monitoramento/:contratoId" element={<Protegida area="monitoramento"><MonitoramentoUnidade /></Protegida>} />
      <Route path="/descontos" element={<Protegida area="descontos"><Descontos /></Protegida>} />
      <Route path="/descontos/repasses" element={<Protegida area="descontos"><Repasses /></Protegida>} />
      <Route path="/descontos/historico" element={<Protegida area="descontos" nivel="edicao"><ImportarHistorico /></Protegida>} />
      <Route path="/descontos/:id" element={<Protegida area="descontos"><Desconto /></Protegida>} />
      <Route path="/admin/usuarios" element={<Protegida area="admin"><Usuarios /></Protegida>} />
      <Route path="/admin/auditoria" element={<Protegida area="admin"><Auditoria /></Protegida>} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export default function App() {
  if (!configurado) {
    return (
      <main className="tela-acesso">
        <Aviso tipo="erro" titulo="Sistema sem configuração">
          Faltam o endereço e a chave pública do Supabase. No GitHub, confira em Settings › Secrets and variables ›
          Actions › Variables os itens VITE_SUPABASE_URL e VITE_SUPABASE_KEY, e publique de novo.
        </Aviso>
      </main>
    );
  }
  return (
    <ProvedorSessao>
      <HashRouter>
        <Rotas />
      </HashRouter>
    </ProvedorSessao>
  );
}
