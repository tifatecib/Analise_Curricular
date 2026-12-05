package br.com.senai.analise.entity;
import jakarta.persistence.*;
import java.time.LocalDateTime;
@Entity @Table(name="historico_acoes")
public class HistoricoAcao {
 @Id @GeneratedValue(strategy=GenerationType.IDENTITY) private Long id;
 @ManyToOne(fetch=FetchType.LAZY) @JoinColumn(name="protocolo_id",nullable=false) private Protocolo protocolo;
 @Column(nullable=false) private String acao;
 @Lob private String descricao;
 @Column(nullable=false) private LocalDateTime registradaEm=LocalDateTime.now();
 public Long getId(){return id;} public Protocolo getProtocolo(){return protocolo;} public void setProtocolo(Protocolo v){protocolo=v;}
 public String getAcao(){return acao;} public void setAcao(String v){acao=v;}
 public String getDescricao(){return descricao;} public void setDescricao(String v){descricao=v;}
 public LocalDateTime getRegistradaEm(){return registradaEm;}
}
