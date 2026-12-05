package br.com.senai.analise.ppc.repository;

import java.util.List;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import br.com.senai.analise.ppc.entity.PpcMatriz;

public interface PpcMatrizRepository extends JpaRepository<PpcMatriz, String> {
    @Override
    @EntityGraph(attributePaths = "courses")
    List<PpcMatriz> findAll();
}
