#!/usr/bin/env python3
"""
Gera o MODELO genérico dos documentos legislativos (templates/documento.docx), usado por
Requerimento, Moção, Projeto de Lei e Ofício (a Indicação tem modelo próprio, indicacao.docx).
Mesmo cabeçalho, brasão, marca-d'água, rodapé, fonte e margens do modelo da Indicação.

Marcadores (preenchidos por scripts/preencher_indicacao.py com "remover_vazios": true, então
seções vazias somem do documento):

  {aviso} {titulo} {autor_linha} {ementa} {destinatario} {vocativo} {considerandos}
  {dispositivo} {titulo_justificativa} {justificativa} {fecho} {local_data}
  {cargo_maiusculo} {vereador}

Uso: python3 gerar_modelo_documento.py templates/documento.docx [--brasao …] [--marca-dagua …] [--assinatura …]
"""
import argparse
from pathlib import Path

from docx import Document
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_LINE_SPACING
from docx.shared import Cm, Pt

from gerar_modelo_indicacao import ENDERECO, SITE, ancorar, estilo_base, par, proporcao


def secao(doc, texto, **kw):
    p = par(doc, texto, **kw)
    p.paragraph_format.space_after = Pt(10)
    return p


def montar(saida: Path, brasao: Path, marca: Path, assinatura: Path | None):
    doc = Document()
    estilo_base(doc)
    sec = doc.sections[0]
    sec.page_width, sec.page_height = Cm(21.0), Cm(29.7)
    sec.top_margin, sec.bottom_margin = Cm(5.0), Cm(2.5)
    sec.left_margin, sec.right_margin = Cm(2.5), Cm(2.5)
    sec.header_distance, sec.footer_distance = Cm(1.25), Cm(1.25)

    cab = sec.header
    cab.is_linked_to_previous = False
    p = cab.paragraphs[0]
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.line_spacing_rule = WD_LINE_SPACING.SINGLE
    p.paragraph_format.space_before = Pt(10)
    alt_b = 2.6
    ancorar(p.add_run(), brasao, alt_b / proporcao(brasao), alt_b, 1.4, 0.75, atras=False, id_=51)
    larg_m = 7.6
    ancorar(p.add_run(), marca, larg_m, larg_m * proporcao(marca), (21.0 - larg_m) / 2, 10.5, atras=True, id_=52)
    r = p.add_run("Câmara Municipal de Americana")
    r.bold = True
    r.font.size = Pt(14)
    p2 = cab.add_paragraph()
    p2.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p2.paragraph_format.line_spacing_rule = WD_LINE_SPACING.SINGLE
    r = p2.add_run("Estado de São Paulo")
    r.bold = True

    rod = sec.footer
    rp = rod.paragraphs[0]
    rp.alignment = WD_ALIGN_PARAGRAPH.CENTER
    rp.add_run(ENDERECO).font.size = Pt(9)
    rp2 = rod.add_paragraph()
    rp2.alignment = WD_ALIGN_PARAGRAPH.CENTER
    rp2.add_run(SITE).font.size = Pt(9)

    secao(doc, "{aviso}", alin=WD_ALIGN_PARAGRAPH.CENTER, negrito=True)
    secao(doc, "{titulo}", alin=WD_ALIGN_PARAGRAPH.CENTER, negrito=True)
    par(doc, "{autor_linha}", negrito=True, esquerda=8)
    secao(doc, "{ementa}", esquerda=8)
    secao(doc, "{destinatario}", alin=WD_ALIGN_PARAGRAPH.LEFT)
    secao(doc, "{vocativo}", primeira=1)
    secao(doc, "{considerandos}", primeira=1)
    secao(doc, "{dispositivo}", primeira=1)
    secao(doc, "{titulo_justificativa}", alin=WD_ALIGN_PARAGRAPH.CENTER, negrito=True)
    secao(doc, "{justificativa}", primeira=1)
    secao(doc, "{fecho}", primeira=1)
    secao(doc, "{local_data}", alin=WD_ALIGN_PARAGRAPH.CENTER)

    if assinatura and assinatura.exists():
        p = par(doc, alin=WD_ALIGN_PARAGRAPH.CENTER, simples=True)
        p.add_run().add_picture(str(assinatura), height=Cm(2.4))
    else:
        for _ in range(3):
            par(doc, alin=WD_ALIGN_PARAGRAPH.CENTER)
    par(doc, "{vereador}", negrito=True, alin=WD_ALIGN_PARAGRAPH.CENTER, simples=True)
    par(doc, "{cargo_maiusculo}", alin=WD_ALIGN_PARAGRAPH.CENTER, simples=True)

    cp = doc.core_properties
    cp.title = "Documento legislativo"
    cp.author = "Gabinete do Vereador Lucas Leoncine"
    cp.language = "pt-BR"
    saida.parent.mkdir(parents=True, exist_ok=True)
    doc.save(saida)


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("saida", nargs="?", default="templates/documento.docx")
    ap.add_argument("--brasao")
    ap.add_argument("--marca-dagua")
    ap.add_argument("--assinatura")
    a = ap.parse_args()
    saida = Path(a.saida)
    pasta = saida.parent
    brasao = Path(a.brasao) if a.brasao else pasta / "brasao-camara.png"
    marca = Path(a.marca_dagua) if a.marca_dagua else pasta / "marca-dagua-camara.png"
    montar(saida, brasao, marca, Path(a.assinatura) if a.assinatura else None)
    print(f"Modelo gerado em {saida}")
