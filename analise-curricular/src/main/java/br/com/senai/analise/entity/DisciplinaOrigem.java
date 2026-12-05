package br.com.senai.analise.entity;
import jakarta.persistence.*;
import java.math.BigDecimal;
@Entity @Table(name="disciplinas_origem")
public class DisciplinaOrigem {
 @Id @GeneratedValue(strategy=GenerationType.IDENTITY) private Long id;
 @Column(nullable=false) private String nome;
 private String ies; private Integer cargaHoraria; private BigDecimal nota;
 private String situacao;
 @Lob private String ementa;
 @ManyToOne(fetch=FetchType.LAZY) @JoinColumn(name="aluno_id", nullable=false) private Aluno aluno;
 public Long getId(){return id;} public String getNome(){return nome;} public void setNome(String v){nome=v;}
 public String getIes(){return ies;} public void setIes(String v){ies=v;}
 public Integer getCargaHoraria(){return cargaHoraria;} public void setCargaHoraria(Integer v){cargaHoraria=v;}
 public BigDecimal getNota(){return nota;} public void setNota(BigDecimal v){nota=v;}
 public String getSituacao(){return situacao;} public void setSituacao(String v){situacao=v;}
 public String getEmenta(){return ementa;} public void setEmenta(String v){ementa=v;}
 public Aluno getAluno(){return aluno;} public void setAluno(Aluno v){aluno=v;}
}
