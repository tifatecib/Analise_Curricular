package br.com.senai.analise.entity;

import jakarta.persistence.*;
import java.time.LocalDateTime;

@Entity
@Table(name="protocolos", uniqueConstraints=@UniqueConstraint(columnNames="numero"))
public class Protocolo {
 @Id @GeneratedValue(strategy=GenerationType.IDENTITY) private Long id;
 @Column(nullable=false, unique=true, length=100) private String numero;
 @Column(nullable=false, length=20) private String matrizPpc;
 @Column(nullable=false, length=200) private String nomeAluno="";
 @Column(length=200) private String iesOrigem="";
 @Column(length=200) private String cursoOrigem="";
 @Lob @Column(nullable=false) private String dadosJson;
 @Column(nullable=false) private LocalDateTime criadoEm;
 @Column(nullable=false) private LocalDateTime atualizadoEm;
 @PrePersist void prePersist(){ criadoEm=LocalDateTime.now(); atualizadoEm=criadoEm; }
 @PreUpdate void preUpdate(){ atualizadoEm=LocalDateTime.now(); }
 public Long getId(){return id;} public String getNumero(){return numero;} public void setNumero(String v){numero=v;}
 public String getMatrizPpc(){return matrizPpc;} public void setMatrizPpc(String v){matrizPpc=v;}
 public String getNomeAluno(){return nomeAluno;} public void setNomeAluno(String v){nomeAluno=v;}
 public String getIesOrigem(){return iesOrigem;} public void setIesOrigem(String v){iesOrigem=v;}
 public String getCursoOrigem(){return cursoOrigem;} public void setCursoOrigem(String v){cursoOrigem=v;}
 public String getDadosJson(){return dadosJson;} public void setDadosJson(String v){dadosJson=v;}
 public LocalDateTime getCriadoEm(){return criadoEm;} public LocalDateTime getAtualizadoEm(){return atualizadoEm;}
}
