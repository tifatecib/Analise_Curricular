package br.com.senai.analise.ppc.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.Table;

@Entity
@Table(name = "PPC_DISCIPLINA")
public class PpcDisciplina {
    @Id
    @Column(length = 160, nullable = false)
    private String id;

    @Column(length = 80, nullable = false)
    private String code;

    @Column(length = 100, nullable = false)
    private String period;

    @Column(length = 240, nullable = false)
    private String name;

    @Column(nullable = false)
    private Integer ch;

    @Column(columnDefinition = "LONGTEXT")
    private String syllabus;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "PPC_MATRIZ_ID", nullable = false)
    private PpcMatriz matriz;

    public String getId() { return id; }
    public void setId(String id) { this.id = id; }
    public String getCode() { return code; }
    public void setCode(String code) { this.code = code; }
    public String getPeriod() { return period; }
    public void setPeriod(String period) { this.period = period; }
    public String getName() { return name; }
    public void setName(String name) { this.name = name; }
    public Integer getCh() { return ch; }
    public void setCh(Integer ch) { this.ch = ch; }
    public String getSyllabus() { return syllabus; }
    public void setSyllabus(String syllabus) { this.syllabus = syllabus; }
    public PpcMatriz getMatriz() { return matriz; }
    public void setMatriz(PpcMatriz matriz) { this.matriz = matriz; }
}
