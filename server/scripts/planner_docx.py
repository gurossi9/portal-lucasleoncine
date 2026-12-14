#!/usr/bin/env python3
"""Fase 8: página do Planner -> Word (.docx), usando o cabeçalho do modelo de documentos do gabinete.

Uso: planner_docx.py <modelo.docx> <saida.docx> <dados.json>
dados = {titulo, subtitulo, rodape, blocos:[{tipo, texto, feito, protocolo, linhas}]} (texto já sem marcações)
"""
import json
import sys

from docx import Document
from docx.shared import Pt, Cm, RGBColor


def limpar_corpo(doc):
    corpo = doc.element.body
    for el in list(corpo):
        if el.tag.endswith("}sectPr"):
            continue
        corpo.remove(el)


def bordas(tab):
    """Bordas finas em todas as células (o modelo do gabinete não tem o estilo "Table Grid")."""
    from docx.oxml import OxmlElement
    from docx.oxml.ns import qn
    tblPr = tab._tbl.tblPr
    b = OxmlElement("w:tblBorders")
    for lado in ("top", "left", "bottom", "right", "insideH", "insideV"):
        e = OxmlElement(f"w:{lado}")
        for k, v in (("val", "single"), ("sz", "4"), ("space", "0"), ("color", "9AA6B8")):
            e.set(qn(f"w:{k}"), v)
        b.append(e)
    tblPr.append(b)


def paragrafo(doc, texto, estilo=None, recuo=None, negrito=False, italico=False, tamanho=None, cor=None):
    p = doc.add_paragraph(style=estilo) if estilo else doc.add_paragraph()
    if recuo is not None:
        p.paragraph_format.left_indent = Cm(recuo)
    p.paragraph_format.space_after = Pt(4)
    for i, linha in enumerate(str(texto or "").split("\n")):
        if i:
            p.add_run().add_break()
        r = p.add_run(linha)
        r.bold = negrito
        r.italic = italico
        if tamanho:
            r.font.size = Pt(tamanho)
        if cor:
            r.font.color.rgb = RGBColor.from_string(cor)
    return p


def main():
    modelo, saida, arq = sys.argv[1:4]
    with open(arq, encoding="utf-8") as f:
        dados = json.load(f)
    doc = Document(modelo)
    limpar_corpo(doc)
    paragrafo(doc, dados.get("titulo", ""), negrito=True, tamanho=16, cor="012355")
    if dados.get("subtitulo"):
        paragrafo(doc, dados["subtitulo"], tamanho=9, cor="5B6B82")
    numero = 0
    for b in dados.get("blocos", []):
        t = b.get("tipo")
        numero = numero + 1 if t == "numerada" else 0
        if t == "titulo1":
            paragrafo(doc, b.get("texto"), negrito=True, tamanho=14, cor="012355")
        elif t == "titulo2":
            paragrafo(doc, b.get("texto"), negrito=True, tamanho=12, cor="012355")
        elif t == "lista":
            paragrafo(doc, "•  " + (b.get("texto") or ""), recuo=0.6)
        elif t == "numerada":
            paragrafo(doc, f"{numero}.  " + (b.get("texto") or ""), recuo=0.6)
        elif t == "checklist":
            marca = "☑" if b.get("feito") else "☐"
            extra = f"  [demanda {b['protocolo']}]" if b.get("protocolo") else ""
            paragrafo(doc, f"{marca}  {b.get('texto') or ''}{extra}", recuo=0.6)
        elif t == "citacao":
            paragrafo(doc, b.get("texto"), recuo=1.0, italico=True, cor="3B4A61")
        elif t == "divisor":
            paragrafo(doc, "—" * 30, cor="9AA6B8")
        elif t == "tabela":
            linhas = b.get("linhas") or [[""]]
            tab = doc.add_table(rows=len(linhas), cols=max(len(l) for l in linhas))
            bordas(tab)
            for i, linha in enumerate(linhas):
                for j, cel in enumerate(linha):
                    c = tab.cell(i, j)
                    c.text = str(cel or "")
                    if i == 0:
                        for r in c.paragraphs[0].runs:
                            r.bold = True
            doc.add_paragraph()
        else:
            paragrafo(doc, b.get("texto"))
    if dados.get("rodape"):
        paragrafo(doc, dados["rodape"], tamanho=8, cor="5B6B82")
    doc.save(saida)


if __name__ == "__main__":
    main()
